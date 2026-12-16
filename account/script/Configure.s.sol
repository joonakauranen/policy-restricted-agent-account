// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import { Script, console } from "forge-std/Script.sol";
import { RestrictedAgentAccount } from "../src/RestrictedAgentAccount.sol";

contract ConfigureScript is Script {
    function run() external {
        uint256 ownerKey = vm.envUint("ETH_PRIVATE_KEY");
        address agent = vm.addr(vm.envUint("AGENT_PRIVATE_KEY"));
        address accountAddr = vm.envAddress("ACCOUNT_ADDRESS");
        address recipient = vm.envAddress("RECIPIENT");
        RestrictedAgentAccount account = RestrictedAgentAccount(payable(accountAddr));

        uint256 fund = vm.envOr("ACCOUNT_FUND_WEI", uint256(0.005 ether));
        uint256 deposit = vm.envOr("DEPOSIT_WEI", uint256(0.01 ether));
        uint256 perTx = vm.envOr("MAX_ETH_PER_TX_WEI", uint256(0.05 ether));
        uint256 perDay = vm.envOr("MAX_ETH_PER_DAY_WEI", uint256(0.05 ether));
        address priceFeed =
            vm.envOr("PRICE_FEED", address(0x694AA1769357215DE4FAC081bf1f309aDC325306));
        uint256 maxOracleDelay = vm.envOr("MAX_ORACLE_DELAY", uint256(1 hours));
        address recipient2 = vm.envOr("RECIPIENT_2", address(0));

        vm.startBroadcast(ownerKey);

        account.setAgent(agent);
        account.setLimits(perTx, perDay);
        account.setAllowed(recipient, true);
        if (recipient2 != address(0)) account.setAllowed(recipient2, true);
        account.setPriceFeed(priceFeed);
        account.setMaxOracleDelay(maxOracleDelay);

        if (address(account).balance < fund) {
            payable(accountAddr).transfer(fund);
        }
        if (account.getDeposit() < deposit) {
            account.addDeposit{ value: deposit }();
        }

        vm.stopBroadcast();

        console.log("account", accountAddr);
        console.log("agent", agent);
        console.log("recipient", recipient);
        console.log("recipient2", recipient2);
        console.log("priceFeed", priceFeed);
        console.log("maxOracleDelay", maxOracleDelay);
        console.log("accountEth", address(account).balance);
        console.log("deposit", account.getDeposit());
    }
}
