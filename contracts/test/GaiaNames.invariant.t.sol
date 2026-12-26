// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Vm} from "forge-std/Vm.sol";
import {GaiaNames} from "../src/GaiaNames.sol";
import {IAddressResolver, IAddrResolver} from "../src/IResolvers.sol";
import {Setup} from "./Setup.sol";

/// @dev Four wallets that trade three gods, and an API whose key was stolen: it signs a voucher
/// for any name and any wallet. Next to the contract it keeps a plain model of what should be
/// recorded, and what someone would know who only listens to the contract's events.
contract World is Setup {
    string[] public labels =
        ["athena", "ares", unicode"아테나", "a-name-too-long-for-one-storage-slot"];
    address[] public wallets;
    /// @dev Where contracts come and go. Without one they look like wallets.
    address[] public sites;

    mapping(string label => address) public holderOf;
    mapping(string label => address) public targetOf;
    mapping(address wallet => string) public labelOf;

    mapping(bytes32 node => address) public heard;
    mapping(bytes32 node => mapping(uint256 coinType => bytes)) public heardOn;

    uint256 public claims;
    uint256 public takeovers;
    uint256 public refusals;

    constructor() {
        setUp();
        string[4] memory people = ["one", "two", "three", "four"];
        for (uint256 i; i < people.length; i++) {
            wallets.push(makeAddr(people[i]));
            if (i < 3) gods.mint(wallets[i]);
        }
        for (uint256 i; i < 3; i++) {
            sites.push(makeAddr(string.concat("site ", vm.toString(i))));
        }
    }

    /// @dev Whoever acts, names of other wallets with a god keep their answers.
    modifier leavesOthersAlone(address actor) {
        address[] memory holders = new address[](labels.length);
        address[] memory before = new address[](labels.length);
        for (uint256 i; i < labels.length; i++) {
            holders[i] = holderOf[labels[i]];
            before[i] = answer(labels[i]);
        }
        _;
        for (uint256 i; i < labels.length; i++) {
            if (before[i] == address(0) || holders[i] == actor) continue;
            assertEq(answer(labels[i]), before[i], "someone else's name changed");
        }
    }

    modifier listens() {
        vm.recordLogs();
        _;
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; i++) {
            Vm.Log memory log = logs[i];
            if (log.topics[0] == IAddrResolver.AddrChanged.selector) {
                heard[log.topics[1]] = abi.decode(log.data, (address));
            } else if (log.topics[0] == IAddressResolver.AddressChanged.selector) {
                (uint256 coinType, bytes memory target) = abi.decode(log.data, (uint256, bytes));
                heardOn[log.topics[1]][coinType] = target;
            }
        }
        // Whatever changes later, it was true when it was said.
        for (uint256 i; i < logs.length; i++) {
            bytes32 node = logs[i].topics[1];
            (address holder,, bool live) = names.recordOf(node);
            if (holder != address(0) && !live) continue;
            assertEq(heardOn[node][ANY_EVM_CHAIN], names.addr(node, ANY_EVM_CHAIN), "said");
        }
    }

    /// @dev One of the wallets, a contract, or one that may still have to come.
    function place(uint256 where) private view returns (address) {
        where %= 8;
        if (where < 4) return wallets[where];
        return where == 4 ? address(gods) : sites[where - 5];
    }

    function expected(uint256 i) public view returns (address) {
        address holder = holderOf[labels[i]];
        return hasGod(holder) ? targetOf[labels[i]] : address(0);
    }

    function hasGod(address wallet) public view returns (bool) {
        return wallet != address(0) && gods.balanceOf(wallet) > 0;
    }

    function recorded(address wallet) external view returns (string memory) {
        return names.labelOf(wallet);
    }

    function answered(uint256 i) external view returns (address) {
        return answer(labels[i]);
    }

    function answeredOn(uint256 i, uint256 coinType) external view returns (bytes memory) {
        return answerOn(labels[i], coinType);
    }

    function forget(address wallet) private {
        string memory label = labelOf[wallet];
        delete holderOf[label];
        delete targetOf[label];
        delete labelOf[wallet];
    }

    function claim(uint256 who, uint256 which, uint256 where)
        external
        leavesOthersAlone(wallets[who % 4])
        listens
    {
        address wallet = wallets[who % 4];
        string memory label = labels[which % 4];
        address target = place(where);
        address holder = holderOf[label];
        uint256 deadline = block.timestamp;
        bytes memory voucher = voucherBy(apiKey, label, wallet, deadline);

        if (!hasGod(wallet)) {
            vm.expectRevert(GaiaNames.NoGod.selector);
        } else if (holder != wallet && hasGod(holder)) {
            vm.expectRevert(abi.encodeWithSelector(GaiaNames.NameHeld.selector, holder));
        } else {
            if (holder != address(0) && holder != wallet) {
                forget(holder);
                takeovers++;
            }
            if (holder != wallet) forget(wallet);
            holderOf[label] = wallet;
            targetOf[label] = target;
            labelOf[wallet] = label;
            claims++;
            vm.prank(wallet);
            names.claim(label, target, deadline, voucher);
            return;
        }
        refusals++;
        vm.prank(wallet);
        names.claim(label, target, deadline, voucher);
    }

    function point(uint256 who, uint256 which, uint256 where)
        external
        leavesOthersAlone(wallets[who % 4])
        listens
    {
        address wallet = wallets[who % 4];
        string memory label = labels[which % 4];
        address target = place(where);
        if (holderOf[label] != wallet) vm.expectRevert(GaiaNames.NotYourName.selector);
        else targetOf[label] = target;
        vm.prank(wallet);
        names.point(label, target);
    }

    function release(uint256 who, uint256 which)
        external
        leavesOthersAlone(wallets[who % 4])
        listens
    {
        address wallet = wallets[who % 4];
        string memory label = labels[which % 4];
        if (holderOf[label] != wallet) vm.expectRevert(GaiaNames.NotYourName.selector);
        else forget(wallet);
        vm.prank(wallet);
        names.release(label);
    }

    function sellGod(uint256 god, uint256 to) external {
        address holder = gods.ownerOf(god % 3);
        vm.prank(holder);
        gods.transferFrom(holder, wallets[to % 4], god % 3);
    }

    function deployOrDestroy(uint256 which) external {
        address site = sites[which % 3];
        vm.etch(site, site.code.length == 0 ? address(gods).code : bytes(""));
    }
}

contract GaiaNamesInvariants is Setup {
    World private world;

    function setUp() public override {
        world = new World();
        bytes4[] memory actions = new bytes4[](5);
        actions[0] = World.claim.selector;
        actions[1] = World.point.selector;
        actions[2] = World.release.selector;
        actions[3] = World.sellGod.selector;
        actions[4] = World.deployOrDestroy.selector;
        targetSelector(FuzzSelector(address(world), actions));
        targetContract(address(world));
    }

    function invariant_ContractAgreesWithTheModel() public view {
        for (uint256 i; i < 4; i++) {
            assertEq(world.answered(i), world.expected(i), "answer");
            address wallet = world.wallets(i);
            assertEq(world.recorded(wallet), world.labelOf(wallet), "label");
        }
    }

    /// @dev As long as they see two things for themselves, which are no events of this contract:
    /// whether the holder still has a god, and whether the name points to a contract now.
    function invariant_ListenersKnowTheAnswers() public view {
        for (uint256 i; i < 4; i++) {
            string memory label = world.labels(i);
            address holder = world.holderOf(label);
            if (holder != address(0) && !world.hasGod(holder)) continue;
            bytes32 node = nodeOf(label);
            address target = world.heard(node);
            assertEq(target, world.answered(i), "heard");
            assertEq(
                world.heardOn(node, ETHEREUM), world.answeredOn(i, ETHEREUM), "heard for Ethereum"
            );
            assertEq(
                target.code.length == 0 ? world.heardOn(node, ETHEREUM) : bytes(""),
                world.answeredOn(i, ANY_EVM_CHAIN),
                "heard for other chains"
            );
        }
    }

    /// @dev One live name per wallet with a god, so three gods never hold more than three names.
    function invariant_NoMoreNamesThanGods() public view {
        uint256 live;
        for (uint256 i; i < 4; i++) {
            if (world.answered(i) != address(0)) live++;
        }
        assertLe(live, 3);
    }

    /// @dev The runs above mean little if hardly anything happened in them.
    function test_WorldReachesEveryCase() public {
        world.claim(0, 0, 0);
        world.claim(1, 0, 1);
        world.sellGod(0, 3);
        world.claim(1, 0, 1);
        assertEq(world.claims(), 2);
        assertEq(world.refusals(), 1);
        assertEq(world.takeovers(), 1);

        world.claim(3, 1, 5);
        bytes memory before = world.answeredOn(1, ANY_EVM_CHAIN);
        assertEq(before, abi.encodePacked(world.sites(0)));
        world.deployOrDestroy(0);
        assertEq(world.answeredOn(1, ANY_EVM_CHAIN), "");
        assertEq(world.heardOn(nodeOf(world.labels(1)), ANY_EVM_CHAIN), before);

        // And the other way round.
        world.point(3, 1, 5);
        assertEq(world.heardOn(nodeOf(world.labels(1)), ANY_EVM_CHAIN), "");
        world.deployOrDestroy(0);
        assertEq(world.answeredOn(1, ANY_EVM_CHAIN), before);
    }
}
