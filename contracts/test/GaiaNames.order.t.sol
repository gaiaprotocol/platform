// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Setup} from "./Setup.sol";

/// @dev Anyone can see a transaction that waits, and get one of their own in before it. So this
/// takes every two transactions of two wallets, from every state they can start from, and sends
/// them in both orders. Everyone has the vouchers they need, as if the API's key was stolen.
contract GaiaNamesOrderTest is Setup {
    enum Action {
        ClaimAthena,
        ClaimAres,
        PointAthena,
        PointAres,
        ReleaseAthena,
        ReleaseAres,
        SellGod,
        BuyGod,
        ReplaceSigner
    }

    struct Name {
        address holder;
        address target;
        bool live;
        address answer;
    }

    uint256 private constant ACTIONS = uint256(type(Action).max) + 1;

    string[2] private labels = ["athena", "ares"];
    address[2] private wallets = [makeAddr("one"), makeAddr("two")];
    address private shop = makeAddr("shop");

    function setUp() public override {
        super.setUp();
        // God 0 for the first wallet, god 1 for the second.
        for (uint256 i; i < 2; i++) {
            gods.mint(wallets[i]);
        }
    }

    function test_OnlyWhoClaimsFirstDependsOnTheOrder() public {
        vm.pauseGasMetering();
        uint256 clean = vm.snapshotState();
        uint256 pairs;
        uint256 races;
        for (uint256 start; start < 36; start++) {
            // From outside, so that each start has memory of its own.
            (uint256 tried, uint256 differed) = this.tryEveryPair(start);
            pairs += tried;
            races += differed;
            vm.revertToState(clean);
        }
        // In 8 of the 36 both would have the same name.
        assertEq(pairs, 28 * ACTIONS * ACTIONS);
        assertGt(races, 0);
    }

    function tryEveryPair(uint256 start) external returns (uint256 pairs, uint256 races) {
        // No name, athena or ares. Then, whether the wallet still has its god.
        uint256[2] memory has = [start % 3, start / 3 % 3];
        bool[2] memory sold = [start / 9 % 2 == 1, start / 18 == 1];
        if (has[0] != 0 && has[0] == has[1]) return (0, 0);
        for (uint256 i; i < 2; i++) {
            if (has[i] != 0) claimAs(wallets[i], labels[has[i] - 1], targetBy(i, ACTIONS));
            if (sold[i]) send(i, Action.SellGod);
        }

        uint256 state = vm.snapshotState();
        for (uint256 i; i < ACTIONS; i++) {
            for (uint256 j; j < ACTIONS; j++) {
                send(0, Action(i));
                send(1, Action(j));
                bytes32 outcome = keccak256(abi.encode(look()));
                vm.revertToState(state);
                send(1, Action(j));
                send(0, Action(i));
                bool same = outcome == keccak256(abi.encode(look()));
                vm.revertToState(state);

                pairs++;
                if (same) continue;
                races++;
                assertTrue(i < 2 || j < 2, "a race without a claim");
            }
        }
    }

    /// @dev An address that shows which wallet chose it.
    function targetBy(uint256 who, uint256 choice) private pure returns (address) {
        return vm.addr((who + 1) * 100 + choice);
    }

    /// @dev Sends a transaction, which may fail, and checks what it did.
    function send(uint256 who, Action action) private {
        address sender = wallets[who];
        address to = address(names);
        uint256 which = uint256(action) % 2;
        string memory label = labels[which];
        address target = targetBy(who, uint256(action));
        bytes memory data;
        if (action <= Action.ClaimAres) {
            bytes memory voucher = voucherBy(apiKey, label, sender, block.timestamp);
            data = abi.encodeCall(names.claim, (label, target, block.timestamp, voucher));
        } else if (action <= Action.PointAres) {
            data = abi.encodeCall(names.point, (label, target));
        } else if (action <= Action.ReleaseAres) {
            data = abi.encodeCall(names.release, (label));
        } else if (action == Action.ReplaceSigner) {
            sender = gaia;
            data = abi.encodeCall(names.setSigner, (shop));
        } else {
            to = address(gods);
            address buyer = action == Action.SellGod ? shop : sender;
            if (action == Action.BuyGod) sender = shop;
            data = abi.encodeCall(gods.transferFrom, (sender, buyer, who));
        }

        Name[2] memory before = look();
        vm.prank(sender);
        (bool sent,) = to.call(data);
        Name[2] memory later = look();
        check(sender, before, later);
        if (sent && action <= Action.PointAres) {
            assertEq(later[which].holder, sender, "not the holder");
            assertEq(later[which].target, target, "not where the holder pointed it");
        }
    }

    function look() private view returns (Name[2] memory now_) {
        for (uint256 i; i < 2; i++) {
            (address holder, address target, bool live) = names.recordOf(nodeOf(labels[i]));
            now_[i] = Name(holder, target, live, answer(labels[i]));
        }
    }

    function check(address sender, Name[2] memory before, Name[2] memory later) private view {
        for (uint256 i; i < 2; i++) {
            if (before[i].live && before[i].holder != sender) {
                assertEq(later[i].holder, before[i].holder, "someone else took the name");
                assertEq(later[i].target, before[i].target, "someone else moved the name");
            }
            if (later[i].holder != before[i].holder && later[i].holder != address(0)) {
                assertEq(later[i].holder, sender, "a name for someone who did not ask");
                assertTrue(later[i].live, "a name without a god");
            }
            assertEq(later[i].answer, later[i].live ? later[i].target : address(0), "answer");

            // Each wallet has the one name that says so, or none.
            bytes32 label = keccak256(bytes(names.labelOf(wallets[i])));
            for (uint256 j; j < 2; j++) {
                bool named = label == keccak256(bytes(labels[j]));
                assertEq(later[j].holder == wallets[i], named, "the two records disagree");
            }
        }
    }
}
