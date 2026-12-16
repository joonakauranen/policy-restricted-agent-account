// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import { Test } from "forge-std/Test.sol";
import { EntryPoint } from "account-abstraction/core/EntryPoint.sol";
import { IAccountExecute } from "account-abstraction/interfaces/IAccountExecute.sol";
import { IEntryPoint } from "account-abstraction/interfaces/IEntryPoint.sol";
import { PackedUserOperation } from "account-abstraction/interfaces/PackedUserOperation.sol";
import { RestrictedAgentAccount } from "../src/RestrictedAgentAccount.sol";
import { RestrictedAgentAccountFactory } from "../src/RestrictedAgentAccountFactory.sol";
import { MockAggregator } from "./MockAggregator.sol";

contract RevertOnReceive {
    receive() external payable {
        revert("nope");
    }
}

contract RestrictedAgentAccountTest is Test {
    uint256 internal ownerKey;
    uint256 internal agentKey;
    uint256 internal strangerKey;
    address internal owner;
    address internal agent;
    address internal stranger;
    address payable internal bundler;
    address payable internal recipient;

    EntryPoint internal entryPoint;
    RestrictedAgentAccountFactory internal factory;
    RestrictedAgentAccount internal account;
    MockAggregator internal feed;

    function setUp() public {
        ownerKey = 0xA11CE;
        agentKey = 0xB0B;
        strangerKey = 0xC0FFEE;
        owner = vm.addr(ownerKey);
        agent = vm.addr(agentKey);
        stranger = vm.addr(strangerKey);
        bundler = payable(makeAddr("bundler"));
        recipient = payable(makeAddr("recipient"));

        vm.deal(owner, 50 ether);
        vm.deal(bundler, 1 ether);

        entryPoint = new EntryPoint();
        factory = new RestrictedAgentAccountFactory(entryPoint);
        account = factory.createAccount(owner, 0);

        vm.deal(address(account), 10 ether);
        vm.prank(owner);
        account.addDeposit{ value: 1 ether }();

        feed = new MockAggregator();
        feed.setRound(1, 2000e8, block.timestamp, 1);
        vm.prank(owner);
        account.setPriceFeed(address(feed));
        vm.prank(owner);
        account.setMaxOracleDelay(1 hours);
    }

    function test_factoryAddressMatchesCreate2() public view {
        assertEq(factory.getAddress(owner, 0), address(account));
    }

    function test_createAccountIdempotent() public {
        RestrictedAgentAccount again = factory.createAccount(owner, 0);
        assertEq(address(again), address(account));
    }

    function test_strangerCannotExecute() public {
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(RestrictedAgentAccount.NotOwner.selector, stranger, owner)
        );
        account.execute(recipient, 0.1 ether, "");
    }

    function test_agentCannotExecute() public {
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(RestrictedAgentAccount.NotOwner.selector, agent, owner)
        );
        account.execute(recipient, 0.1 ether, "");
    }

    function test_ownerCanExecute() public {
        vm.prank(owner);
        account.execute(recipient, 0.1 ether, "");
        assertEq(recipient.balance, 0.1 ether);
    }

    function test_onlyEntryPointValidateUserOp() public {
        PackedUserOperation memory op = _blankOp();
        vm.expectRevert();
        account.validateUserOp(op, bytes32(0), 0);
    }

    function test_agentSendAllowedRecipient() public {
        _configureAgent(0.05 ether, 0.05 ether);
        _handle(_agentExecuteOp(recipient, 0.01 ether, ""));
        assertEq(recipient.balance, 0.01 ether);
        assertEq(account.daySpent(), 0.01 ether);
        assertEq(agent.balance, 0);
    }

    function test_unknownRecipientReverts() public {
        _configureAgent(1 ether, 1 ether);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentExecuteOp(payable(makeAddr("other")), 0.01 ether, "");
        _handleOps(ops);
        assertEq(account.daySpent(), 0);
    }

    function test_overCapAndPlusOneWei() public {
        _configureAgent(1 ether, 1 ether);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentExecuteOp(recipient, 1 ether + 1, "");
        _handleOps(ops);
        assertEq(recipient.balance, 0);
        assertEq(account.daySpent(), 0);

        ops[0] = _agentExecuteOp(recipient, 1 ether, "");
        _handleOps(ops);
        assertEq(recipient.balance, 1 ether);
        assertEq(account.daySpent(), 1 ether);
    }

    function test_dayCapAggregates() public {
        _configureAgent(0.4 ether, 0.5 ether);
        _handle(_agentExecuteOp(recipient, 0.3 ether, ""));
        _handle(_agentExecuteOp(recipient, 0.2 ether, ""));
        assertEq(recipient.balance, 0.5 ether);
        assertEq(account.daySpent(), 0.5 ether);

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentExecuteOp(recipient, 1 wei, "");
        _handleOps(ops);
        assertEq(account.daySpent(), 0.5 ether);
    }

    function test_failedCallDoesNotKeepSpend() public {
        RevertOnReceive sink = new RevertOnReceive();
        vm.prank(owner);
        account.setAgent(agent);
        vm.prank(owner);
        account.setLimits(1 ether, 1 ether);
        vm.prank(owner);
        account.setAllowed(address(sink), true);

        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentExecuteOp(payable(address(sink)), 0.1 ether, "");
        _handleOps(ops);
        assertEq(account.daySpent(), 0);
        assertEq(address(sink).balance, 0);
    }

    function test_agentRawExecuteCalldataFails() public {
        _configureAgent(1 ether, 1 ether);
        PackedUserOperation memory op = _unsignedOp(
            abi.encodeWithSelector(
                bytes4(keccak256("execute(address,uint256,bytes)")),
                recipient,
                0.01 ether,
                bytes("")
            )
        );
        op.signature = _sign(agentKey, op);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.expectRevert(
            abi.encodeWithSelector(IEntryPoint.FailedOp.selector, 0, "AA24 signature error")
        );
        _handleOps(ops);
    }

    function test_agentCannotChangePolicy() public {
        _configureAgent(1 ether, 1 ether);
        bytes memory data = abi.encodeCall(RestrictedAgentAccount.setAgent, (stranger));
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentExecuteOp(payable(address(account)), 0, data);
        _handleOps(ops);
        assertEq(account.agent(), agent);
    }

    function test_unknownAndRevokedAgentFail() public {
        _configureAgent(1 ether, 1 ether);
        PackedUserOperation memory op = _agentExecuteOp(recipient, 0.01 ether, "");
        op.signature = _sign(strangerKey, op);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.expectRevert(
            abi.encodeWithSelector(IEntryPoint.FailedOp.selector, 0, "AA24 signature error")
        );
        _handleOps(ops);

        vm.prank(owner);
        account.setAgent(address(0));
        ops[0] = _agentExecuteOp(recipient, 0.01 ether, "");
        vm.expectRevert(
            abi.encodeWithSelector(IEntryPoint.FailedOp.selector, 0, "AA24 signature error")
        );
        _handleOps(ops);
    }

    function test_onlyOwnerAdmin() public {
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(RestrictedAgentAccount.NotOwner.selector, agent, owner)
        );
        account.setAgent(agent);
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(RestrictedAgentAccount.NotOwner.selector, stranger, owner)
        );
        account.setAllowed(recipient, true);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(RestrictedAgentAccount.NotOwner.selector, agent, owner)
        );
        account.setLimits(1, 1);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(RestrictedAgentAccount.NotOwner.selector, agent, owner)
        );
        account.setPriceFeed(address(feed));
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(RestrictedAgentAccount.NotOwner.selector, agent, owner)
        );
        account.setMaxOracleDelay(1);
    }

    function test_payUsdConvertsFromFeedAndEmits() public {
        _configureAgent(1 ether, 1 ether);
        uint256 usdAmount = 1e8; // $1.00
        uint256 expectedEth = 0.0005 ether; // $1 at $2000/ETH

        vm.expectEmit(true, true, false, true, address(account));
        emit RestrictedAgentAccount.UsdPaymentExecuted(
            recipient, usdAmount, expectedEth, address(feed), 1, 2000e8, 8, block.timestamp
        );
        _handle(_agentPayUsdOp(recipient, usdAmount));

        assertEq(recipient.balance, expectedEth);
        assertEq(account.daySpent(), expectedEth);
        assertEq(agent.balance, 0);
    }

    function test_payUsdIgnoresCallerSuppliedRate() public {
        _configureAgent(1 ether, 1 ether);
        feed.setRound(2, 4000e8, block.timestamp, 2);
        _handle(_agentPayUsdOp(recipient, 1e8));
        // $1 at $4000/ETH is 0.00025 ETH, not the $2000 rate.
        assertEq(recipient.balance, 0.00025 ether);
        assertEq(account.daySpent(), 0.00025 ether);
    }

    function test_payUsdStaleFeedReverts() public {
        _configureAgent(1 ether, 1 ether);
        vm.warp(2 hours);
        feed.setRound(1, 2000e8, block.timestamp - 1 hours - 1, 1);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentPayUsdOp(recipient, 1e8);
        _handleOps(ops);
        assertEq(recipient.balance, 0);
        assertEq(account.daySpent(), 0);
    }

    function test_payUsdNegativeAnswerReverts() public {
        _configureAgent(1 ether, 1 ether);
        feed.setRound(1, -1, block.timestamp, 1);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentPayUsdOp(recipient, 1e8);
        _handleOps(ops);
        assertEq(recipient.balance, 0);
        assertEq(account.daySpent(), 0);
    }

    function test_payUsdZeroAnswerReverts() public {
        _configureAgent(1 ether, 1 ether);
        feed.setRound(1, 0, block.timestamp, 1);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentPayUsdOp(recipient, 1e8);
        _handleOps(ops);
        assertEq(recipient.balance, 0);
        assertEq(account.daySpent(), 0);
    }

    function test_payUsdIncompleteRoundReverts() public {
        _configureAgent(1 ether, 1 ether);
        feed.setRound(5, 2000e8, block.timestamp, 4);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentPayUsdOp(recipient, 1e8);
        _handleOps(ops);
        assertEq(recipient.balance, 0);
        assertEq(account.daySpent(), 0);
    }

    function test_payUsdUnknownRecipientReverts() public {
        _configureAgent(1 ether, 1 ether);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentPayUsdOp(payable(makeAddr("other")), 1e8);
        _handleOps(ops);
        assertEq(account.daySpent(), 0);
    }

    function test_payUsdOverPerTxAfterConversionReverts() public {
        _configureAgent(0.0004 ether, 1 ether);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentPayUsdOp(recipient, 1e8); // 0.0005 ETH at $2000
        _handleOps(ops);
        assertEq(recipient.balance, 0);
        assertEq(account.daySpent(), 0);
    }

    function test_payUsdOverDailyAfterConversionReverts() public {
        _configureAgent(1 ether, 0.0004 ether);
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = _agentPayUsdOp(recipient, 1e8);
        _handleOps(ops);
        assertEq(recipient.balance, 0);
        assertEq(account.daySpent(), 0);
    }

    function test_payUsdDirectCallReverts() public {
        _configureAgent(1 ether, 1 ether);
        vm.prank(agent);
        vm.expectRevert(RestrictedAgentAccount.NotSelf.selector);
        account.payUsd(recipient, 1e8);
        vm.prank(owner);
        vm.expectRevert(RestrictedAgentAccount.NotSelf.selector);
        account.payUsd(recipient, 1e8);
    }

    function test_payUsdOwnerUserOpWorks() public {
        vm.prank(owner);
        account.setLimits(1 ether, 1 ether);
        vm.prank(owner);
        account.setAllowed(recipient, true);
        bytes memory data = abi.encodeCall(RestrictedAgentAccount.payUsd, (recipient, uint256(1e8)));
        PackedUserOperation memory op =
            _unsignedOp(_executeUserOpCalldata(address(account), 0, data));
        op.signature = _sign(ownerKey, op);
        _handle(op);
        assertEq(recipient.balance, 0.0005 ether);
        assertEq(account.daySpent(), 0.0005 ether);
    }

    function test_setPriceFeedRejectsZero() public {
        vm.prank(owner);
        vm.expectRevert(RestrictedAgentAccount.InvalidPriceFeed.selector);
        account.setPriceFeed(address(0));
    }

    function test_ownerUserOpUnrestricted() public {
        PackedUserOperation memory op = _unsignedOp(_executeUserOpCalldata(stranger, 0.2 ether, ""));
        op.signature = _sign(ownerKey, op);
        _handle(op);
        assertEq(stranger.balance, 0.2 ether);
        assertEq(account.daySpent(), 0);
    }

    function test_directExecuteUserOpRejected() public {
        _configureAgent(1 ether, 1 ether);
        PackedUserOperation memory op = _agentExecuteOp(recipient, 0.01 ether, "");
        vm.expectRevert();
        account.executeUserOp(op, bytes32(0));
    }

    function _configureAgent(
        uint256 perTx,
        uint256 perDay
    ) internal {
        vm.prank(owner);
        account.setAgent(agent);
        vm.prank(owner);
        account.setLimits(perTx, perDay);
        vm.prank(owner);
        account.setAllowed(recipient, true);
    }

    function _handle(
        PackedUserOperation memory op
    ) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
    }

    function _handleOps(
        PackedUserOperation[] memory ops
    ) internal {
        vm.prank(bundler, bundler);
        entryPoint.handleOps(ops, bundler);
    }

    function _agentExecuteOp(
        address to,
        uint256 value,
        bytes memory data
    ) internal view returns (PackedUserOperation memory op) {
        op = _unsignedOp(_executeUserOpCalldata(to, value, data));
        op.signature = _sign(agentKey, op);
    }

    function _agentPayUsdOp(
        address to,
        uint256 usdAmount
    ) internal view returns (PackedUserOperation memory op) {
        bytes memory data = abi.encodeCall(RestrictedAgentAccount.payUsd, (to, usdAmount));
        op = _unsignedOp(_executeUserOpCalldata(address(account), 0, data));
        op.signature = _sign(agentKey, op);
    }

    function _executeUserOpCalldata(
        address to,
        uint256 value,
        bytes memory data
    ) internal pure returns (bytes memory) {
        return abi.encodePacked(
            IAccountExecute.executeUserOp.selector,
            abi.encodeWithSelector(
                bytes4(keccak256("execute(address,uint256,bytes)")), to, value, data
            )
        );
    }

    function _unsignedOp(
        bytes memory callData
    ) internal view returns (PackedUserOperation memory op) {
        op.sender = address(account);
        op.nonce = entryPoint.getNonce(address(account), 0);
        op.callData = callData;
        op.accountGasLimits = bytes32((uint256(1_000_000) << 128) | uint256(1_000_000));
        op.preVerificationGas = 100_000;
        op.gasFees = bytes32((uint256(1 gwei) << 128) | uint256(1 gwei));
    }

    function _blankOp() internal view returns (PackedUserOperation memory op) {
        op.sender = address(account);
    }

    function _sign(
        uint256 key,
        PackedUserOperation memory op
    ) internal view returns (bytes memory) {
        bytes32 hash = entryPoint.getUserOpHash(op);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, hash);
        return abi.encodePacked(r, s, v);
    }
}
