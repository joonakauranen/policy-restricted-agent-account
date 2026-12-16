// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import { Create2 } from "@openzeppelin/contracts/utils/Create2.sol";
import { IEntryPoint } from "account-abstraction/interfaces/IEntryPoint.sol";
import { RestrictedAgentAccount } from "./RestrictedAgentAccount.sol";

/// @notice CREATE2 factory. initCode is factory address || createAccount(owner, salt).
contract RestrictedAgentAccountFactory {
    IEntryPoint public immutable entryPoint;

    constructor(
        IEntryPoint _entryPoint
    ) {
        entryPoint = _entryPoint;
    }

    function createAccount(
        address owner,
        uint256 salt
    ) public returns (RestrictedAgentAccount account) {
        address addr = getAddress(owner, salt);
        if (addr.code.length > 0) {
            return RestrictedAgentAccount(payable(addr));
        }
        account = new RestrictedAgentAccount{ salt: bytes32(salt) }(entryPoint, owner);
    }

    function getAddress(
        address owner,
        uint256 salt
    ) public view returns (address) {
        bytes memory bytecode = abi.encodePacked(
            type(RestrictedAgentAccount).creationCode, abi.encode(entryPoint, owner)
        );
        return Create2.computeAddress(bytes32(salt), keccak256(bytecode));
    }
}
