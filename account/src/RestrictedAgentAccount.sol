// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import { ECDSA } from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import { BaseAccount } from "account-abstraction/core/BaseAccount.sol";
import {
    SIG_VALIDATION_FAILED,
    SIG_VALIDATION_SUCCESS
} from "account-abstraction/core/Helpers.sol";
import { IAccountExecute } from "account-abstraction/interfaces/IAccountExecute.sol";
import { IEntryPoint } from "account-abstraction/interfaces/IEntryPoint.sol";
import { PackedUserOperation } from "account-abstraction/interfaces/PackedUserOperation.sol";
import { Exec } from "account-abstraction/utils/Exec.sol";
import { AggregatorV3Interface } from "./interfaces/AggregatorV3Interface.sol";

/**
 * @title RestrictedAgentAccount
 * @notice Owner-controlled ERC-4337 account. One agent EOA may send ETH to an
 *         allowlist, under a per-tx and per-day cap. The agent never holds ETH.
 *         USD-denominated payments read Chainlink ETH/USD on-chain; the agent
 *         cannot supply the rate. `usdAmount` uses 8 decimals ($1.00 = 1e8).
 *
 * Invariants:
 * 1. Agent never owns the ETH.
 * 2. Agent can move ETH only through a signed executeUserOp.
 * 3. That call is either an ETH transfer to an allowlisted address, or a
 *    self-call to payUsd which converts USD via the configured feed and
 *    sends the resulting ETH to an allowlisted address, within caps.
 * 4. Agent cannot change owner, agent, limits, allowlist, or feed config.
 * 5. Spend is updated in the same transaction as the transfer (revert rolls it back).
 *
 * Residual risks: owner key is total loss; agent key spends up to the cap to the
 * current allowlist; caps do not cover EntryPoint gas; canonical EntryPoint is
 * shared infrastructure; the feed's correctness is a trust assumption; audit
 * before real value.
 */
contract RestrictedAgentAccount is BaseAccount, IAccountExecute {
    uint256 public constant DAY = 1 days;
    uint8 public constant USD_DECIMALS = 8;
    bytes4 private constant EXECUTE_SELECTOR = bytes4(keccak256("execute(address,uint256,bytes)"));

    IEntryPoint private immutable _entryPoint;

    address public owner;
    address public agent;
    mapping(address => bool) public allowed;
    uint256 public maxEthPerTx;
    uint256 public maxEthPerDay;
    uint256 public dayStart;
    uint256 public daySpent;
    AggregatorV3Interface public priceFeed;
    uint256 public maxOracleDelay;

    error NotOwner(address msgSender, address owner);
    error InvalidOwner();
    error UnauthorizedSigner(address signer);
    error InvalidCallData();
    error CalldataNotEmpty();
    error SelfCall();
    error NotSelf();
    error RecipientNotAllowed(address recipient);
    error OverPerTxLimit(uint256 value, uint256 maxEthPerTx);
    error OverDailyLimit(uint256 value, uint256 remaining);
    error PriceFeedNotSet();
    error InvalidPriceFeed();
    error InvalidUsdAmount();
    error InvalidOracleAnswer(int256 answer);
    error IncompleteOracleRound(uint80 roundId, uint80 answeredInRound);
    error StaleOraclePrice(uint256 updatedAt, uint256 maxOracleDelay);
    error ZeroEthAmount();

    event AgentSet(address indexed agent);
    event LimitsSet(uint256 maxEthPerTx, uint256 maxEthPerDay);
    event AllowedSet(address indexed recipient, bool allowed);
    event PriceFeedSet(address indexed feed);
    event MaxOracleDelaySet(uint256 maxOracleDelay);
    event UsdPaymentExecuted(
        address indexed recipient,
        uint256 usdAmount,
        uint256 ethAmount,
        address indexed feed,
        uint80 roundId,
        int256 answer,
        uint8 decimals,
        uint256 updatedAt
    );

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner(msg.sender, owner);
        _;
    }

    constructor(
        IEntryPoint anEntryPoint,
        address anOwner
    ) {
        if (anOwner == address(0)) revert InvalidOwner();
        _entryPoint = anEntryPoint;
        owner = anOwner;
    }

    receive() external payable { }

    function entryPoint() public view virtual override returns (IEntryPoint) {
        return _entryPoint;
    }

    /// @notice Authorize or revoke the agent. Revoke with address(0). Resets daily spend.
    function setAgent(
        address newAgent
    ) external onlyOwner {
        agent = newAgent;
        dayStart = block.timestamp;
        daySpent = 0;
        emit AgentSet(newAgent);
    }

    function setLimits(
        uint256 perTx,
        uint256 perDay
    ) external onlyOwner {
        maxEthPerTx = perTx;
        maxEthPerDay = perDay;
        emit LimitsSet(perTx, perDay);
    }

    function setAllowed(
        address recipient,
        bool isAllowed
    ) external onlyOwner {
        allowed[recipient] = isAllowed;
        emit AllowedSet(recipient, isAllowed);
    }

    function setPriceFeed(
        address feed
    ) external onlyOwner {
        if (feed == address(0)) revert InvalidPriceFeed();
        priceFeed = AggregatorV3Interface(feed);
        emit PriceFeedSet(feed);
    }

    function setMaxOracleDelay(
        uint256 delay
    ) external onlyOwner {
        maxOracleDelay = delay;
        emit MaxOracleDelaySet(delay);
    }

    function getDeposit() public view returns (uint256) {
        return entryPoint().balanceOf(address(this));
    }

    function addDeposit() public payable {
        entryPoint().depositTo{ value: msg.value }(address(this));
    }

    function withdrawDepositTo(
        address payable withdrawAddress,
        uint256 amount
    ) public onlyOwner {
        entryPoint().withdrawTo(withdrawAddress, amount);
    }

    /// @notice Convert `usdAmount` (8 decimals) using the configured Chainlink
    ///         ETH/USD feed and send that much ETH to an allowlisted recipient.
    ///         Only callable via a self-call from executeUserOp / owner execute.
    function payUsd(
        address to,
        uint256 usdAmount
    ) external {
        if (msg.sender != address(this)) revert NotSelf();
        if (usdAmount == 0) revert InvalidUsdAmount();
        if (to == address(this)) revert SelfCall();
        if (!allowed[to]) revert RecipientNotAllowed(to);

        address feed = address(priceFeed);
        if (feed == address(0)) revert PriceFeedNotSet();

        (uint80 roundId, int256 answer,, uint256 updatedAt, uint80 answeredInRound) =
            priceFeed.latestRoundData();
        uint8 decimals = priceFeed.decimals();

        if (answer <= 0) revert InvalidOracleAnswer(answer);
        if (answeredInRound < roundId) {
            revert IncompleteOracleRound(roundId, answeredInRound);
        }
        if (updatedAt == 0 || block.timestamp > updatedAt + maxOracleDelay) {
            revert StaleOraclePrice(updatedAt, maxOracleDelay);
        }

        uint256 ethAmount = _usdToEth(usdAmount, uint256(answer), decimals);
        if (ethAmount == 0) revert ZeroEthAmount();

        _consumeEthSpend(ethAmount);
        _executeCall(to, ethAmount, "");
        emit UsdPaymentExecuted(
            to, usdAmount, ethAmount, feed, roundId, answer, decimals, updatedAt
        );
    }

    /// @inheritdoc IAccountExecute
    function executeUserOp(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash
    ) external {
        _requireFromEntryPoint();
        address signer = _recoverSigner(userOpHash, userOp.signature);
        (address target, uint256 value, bytes memory data) = _decodeExecute(userOp.callData);

        if (signer == owner) {
            _executeCall(target, value, data);
            return;
        }
        if (signer != agent || agent == address(0)) {
            revert UnauthorizedSigner(signer);
        }
        _agentCall(target, value, data);
    }

    function _requireForExecute() internal view virtual override {
        if (msg.sender != owner) revert NotOwner(msg.sender, owner);
    }

    function _validateSignature(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash
    ) internal view virtual override returns (uint256 validationData) {
        address signer = _recoverSigner(userOpHash, userOp.signature);
        if (signer == owner) {
            return SIG_VALIDATION_SUCCESS;
        }
        if (signer == address(0) || signer != agent || agent == address(0)) {
            return SIG_VALIDATION_FAILED;
        }
        if (
            userOp.callData.length < 4
                || bytes4(userOp.callData[0:4]) != IAccountExecute.executeUserOp.selector
        ) {
            return SIG_VALIDATION_FAILED;
        }
        return SIG_VALIDATION_SUCCESS;
    }

    function _recoverSigner(
        bytes32 userOpHash,
        bytes calldata signature
    ) internal pure returns (address) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(userOpHash, signature);
        if (err != ECDSA.RecoverError.NoError) return address(0);
        return recovered;
    }

    function _decodeExecute(
        bytes calldata callData
    ) internal pure returns (address target, uint256 value, bytes memory data) {
        if (callData.length < 4) revert InvalidCallData();
        if (bytes4(callData[0:4]) != IAccountExecute.executeUserOp.selector) {
            revert InvalidCallData();
        }
        bytes calldata inner = callData[4:];
        if (inner.length < 4) revert InvalidCallData();
        if (bytes4(inner[0:4]) != EXECUTE_SELECTOR) revert InvalidCallData();
        (target, value, data) = abi.decode(inner[4:], (address, uint256, bytes));
    }

    function _agentCall(
        address target,
        uint256 value,
        bytes memory data
    ) internal {
        if (data.length == 0) {
            if (target == address(this)) revert SelfCall();
            if (!allowed[target]) revert RecipientNotAllowed(target);
            _consumeEthSpend(value);
            _executeCall(target, value, data);
            return;
        }
        if (
            target == address(this) && value == 0 && data.length >= 4
                && bytes4(data) == this.payUsd.selector
        ) {
            _executeCall(target, value, data);
            return;
        }
        if (target == address(this)) revert SelfCall();
        revert CalldataNotEmpty();
    }

    function _usdToEth(
        uint256 usdAmount,
        uint256 answer,
        uint8 feedDecimals
    ) internal pure returns (uint256) {
        uint256 scale = 10 ** (18 + uint256(feedDecimals) - uint256(USD_DECIMALS));
        return (usdAmount * scale) / answer;
    }

    function _consumeEthSpend(
        uint256 value
    ) internal {
        _rolloverDay();
        if (value > maxEthPerTx) revert OverPerTxLimit(value, maxEthPerTx);
        if (daySpent >= maxEthPerDay || value > maxEthPerDay - daySpent) {
            uint256 remaining = daySpent >= maxEthPerDay ? 0 : maxEthPerDay - daySpent;
            revert OverDailyLimit(value, remaining);
        }
        daySpent += value;
    }

    function _rolloverDay() internal {
        if (dayStart == 0) {
            dayStart = block.timestamp;
            daySpent = 0;
            return;
        }
        if (block.timestamp >= dayStart + DAY) {
            dayStart += ((block.timestamp - dayStart) / DAY) * DAY;
            daySpent = 0;
        }
    }

    function _executeCall(
        address target,
        uint256 value,
        bytes memory data
    ) internal {
        bool ok = Exec.call(target, value, data, gasleft());
        if (!ok) Exec.revertWithReturnData();
    }
}
