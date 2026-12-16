// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract MockAggregator {
    uint8 public decimals = 8;
    uint80 public roundId = 1;
    int256 public answer = 2000e8;
    uint256 public startedAt;
    uint256 public updatedAt;
    uint80 public answeredInRound = 1;

    function setDecimals(
        uint8 value
    ) external {
        decimals = value;
    }

    function setRound(
        uint80 id,
        int256 ans,
        uint256 updated,
        uint80 answered
    ) external {
        roundId = id;
        answer = ans;
        updatedAt = updated;
        answeredInRound = answered;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (roundId, answer, startedAt, updatedAt, answeredInRound);
    }
}
