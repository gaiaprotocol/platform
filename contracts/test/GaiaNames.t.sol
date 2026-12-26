// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {GaiaNames} from "../src/GaiaNames.sol";
import {IAddressResolver, IAddrResolver} from "../src/IResolvers.sol";
import {RootResolver, Setup} from "./Setup.sol";

contract GaiaNamesTest is Setup {
    uint256 private constant BASE = ANY_EVM_CHAIN + 8453;

    address private athena;
    address private ares;
    address private mortal = makeAddr("mortal");
    address private elsewhere = makeAddr("elsewhere");

    function setUp() public override {
        super.setUp();
        athena = godHolder("athena");
        ares = godHolder("ares");
    }

    /// @dev A wallet gives its only god to someone.
    function sellGod(address from, uint256 god, address to) private {
        vm.prank(from);
        gods.transferFrom(from, to, god);
        assertEq(gods.balanceOf(from), 0);
    }

    /// @dev Both events of ENSIP-9 for Ethereum, in the order of ENS's own resolver, and then the
    /// one for all other EVM chains.
    function expectAnnounced(string memory label, address target, bytes memory onOtherChains)
        private
    {
        bytes32 node = nodeOf(label);
        vm.expectEmit(address(names));
        emit IAddressResolver.AddressChanged(
            node, ETHEREUM, target == address(0) ? bytes("") : abi.encodePacked(target)
        );
        vm.expectEmit(address(names));
        emit IAddrResolver.AddrChanged(node, target);
        vm.expectEmit(address(names));
        emit IAddressResolver.AddressChanged(node, ANY_EVM_CHAIN, onOtherChains);
    }

    function expectAnnounced(string memory label, address target) private {
        expectAnnounced(label, target, target == address(0) ? bytes("") : abi.encodePacked(target));
    }

    // Claiming

    function test_ClaimedNameAnswersWithItsHolder() public {
        assertEq(answer("athena"), address(0));
        vm.expectEmit(address(names));
        emit GaiaNames.Claimed(nodeOf("athena"), athena, "athena");
        vm.expectEmit(address(names));
        emit IAddrResolver.AddrChanged(nodeOf("athena"), athena);
        claimAs(athena, "athena");

        assertEq(answer("athena"), athena);
        assertEq(names.addr(nodeOf("athena")), athena);
        assertEq(names.addr(nodeOf("athena"), ETHEREUM), abi.encodePacked(athena));
        assertEq(names.labelOf(athena), "athena");
        (address holder, address target, bool live) = names.recordOf(nodeOf("athena"));
        assertEq(holder, athena);
        assertEq(target, athena);
        assertTrue(live);
    }

    function test_NameCanPointElsewhere() public {
        claimAs(athena, "athena", elsewhere);
        assertEq(answer("athena"), elsewhere);
        assertEq(answerOn("athena", ETHEREUM), abi.encodePacked(elsewhere));
        assertEq(names.labelOf(elsewhere), "");
        (address holder, address target,) = names.recordOf(nodeOf("athena"));
        assertEq(holder, athena);
        assertEq(target, elsewhere);
    }

    function test_ClaimNeedsAGod() public {
        uint256 deadline = block.timestamp;
        bytes memory voucher = voucherBy(apiKey, "hermes", mortal, deadline);
        vm.expectRevert(GaiaNames.NoGod.selector);
        vm.prank(mortal);
        names.claim("hermes", mortal, deadline, voucher);
    }

    function test_ClaimNeedsTheVoucherOfThisNameWalletAndTime() public {
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory voucher = voucherBy(apiKey, "athena", athena, deadline);
        (, uint256 otherKey) = makeAddrAndKey("someone else");

        vm.startPrank(athena);
        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        names.claim("athens", athena, deadline, voucher);
        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        names.claim("athena", athena, deadline + 1, voucher);
        bytes memory forged = voucherBy(otherKey, "athena", athena, deadline);
        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        names.claim("athena", athena, deadline, forged);
        vm.expectRevert(
            abi.encodeWithSelector(ECDSA.ECDSAInvalidSignatureLength.selector, uint256(0))
        );
        names.claim("athena", athena, deadline, "");
        vm.stopPrank();

        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        vm.prank(ares);
        names.claim("athena", ares, deadline, voucher);

        vm.warp(deadline + 1);
        vm.expectRevert(GaiaNames.VoucherExpired.selector);
        vm.prank(athena);
        names.claim("athena", athena, deadline, voucher);

        vm.warp(deadline);
        vm.prank(athena);
        names.claim("athena", athena, deadline, voucher);
        assertEq(answer("athena"), athena);
    }

    function test_VoucherCountsForOneContractOnOneChain() public {
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory voucher = voucherBy(apiKey, "athena", athena, deadline);
        GaiaNames other = new GaiaNames(gods, root, address(0), api, gaia);
        vm.startPrank(athena);
        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        other.claim("athena", athena, deadline, voucher);
        vm.chainId(5);
        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        names.claim("athena", athena, deadline, voucher);
    }

    /// @dev A signature can be mirrored or shortened (ERC-2098) by anyone who has it.
    function test_VouchersCountInOneFormOnly() public {
        uint256 deadline = block.timestamp;
        bytes memory voucher = voucherBy(apiKey, "athena", athena, deadline);
        (bytes32 r, uint256 s, bytes1 v) =
            abi.decode(bytes.concat(voucher, new bytes(31)), (bytes32, uint256, bytes1));
        uint256 otherS = SECP256K1_ORDER - s;
        vm.startPrank(athena);
        vm.expectRevert(
            abi.encodeWithSelector(ECDSA.ECDSAInvalidSignatureS.selector, bytes32(otherS))
        );
        names.claim(
            "athena", athena, deadline, abi.encodePacked(r, otherS, v == 0x1b ? 0x1c : 0x1b)
        );
        vm.expectRevert(
            abi.encodeWithSelector(ECDSA.ECDSAInvalidSignatureLength.selector, uint256(64))
        );
        names.claim("athena", athena, deadline, abi.encodePacked(r, v == 0x1b ? s : s | (1 << 255)));
        names.claim("athena", athena, deadline, voucher);
        assertEq(answer("athena"), athena);
    }

    function test_EmptyLabelIsNoName() public {
        uint256 deadline = block.timestamp;
        bytes memory voucher = voucherBy(apiKey, "", athena, deadline);
        vm.expectRevert(GaiaNames.EmptyLabel.selector);
        vm.prank(athena);
        names.claim("", athena, deadline, voucher);
    }

    function test_NameMustPointSomewhere() public {
        uint256 deadline = block.timestamp;
        bytes memory voucher = voucherBy(apiKey, "athena", athena, deadline);
        vm.startPrank(athena);
        vm.expectRevert(GaiaNames.NoTarget.selector);
        names.claim("athena", address(0), deadline, voucher);
        names.claim("athena", athena, deadline, voucher);
        vm.expectRevert(GaiaNames.NoTarget.selector);
        names.point("athena", address(0));
    }

    // Holding

    function test_NobodyTakesANameWhoseHolderHasAGod() public {
        claimAs(athena, "athena");
        uint256 deadline = block.timestamp;
        // Even with the API's own key.
        bytes memory voucher = voucherBy(apiKey, "athena", ares, deadline);
        vm.expectRevert(abi.encodeWithSelector(GaiaNames.NameHeld.selector, athena));
        vm.prank(ares);
        names.claim("athena", ares, deadline, voucher);
        assertEq(answer("athena"), athena);
    }

    /// @dev Gods can be lent for a single transaction. This test runs in one.
    function test_ABorrowedGodGetsNobodyAName() public {
        claimAs(athena, "athena");
        sellGod(ares, 1, mortal);
        uint256 deadline = block.timestamp;
        bytes memory voucher = voucherBy(apiKey, "athena", mortal, deadline);
        vm.expectRevert(abi.encodeWithSelector(GaiaNames.NameHeld.selector, athena));
        vm.prank(mortal);
        names.claim("athena", mortal, deadline, voucher);
        claimAs(mortal, "ares");
        assertEq(answer("ares"), mortal);

        sellGod(mortal, 1, ares);
        assertEq(answer("athena"), athena);
        assertEq(answer("ares"), address(0));
        // Nor does it keep the name from others.
        claimAs(ares, "ares");
        assertEq(answer("ares"), ares);
        assertEq(names.labelOf(mortal), "");
    }

    function test_OnlyTheHolderChangesTheName() public {
        claimAs(athena, "athena");
        claimAs(ares, "ares");
        // Not another holder, nor those who run the contract and the API.
        address[3] memory others = [ares, gaia, api];
        for (uint256 i; i < others.length; i++) {
            vm.startPrank(others[i]);
            vm.expectRevert(GaiaNames.NotYourName.selector);
            names.point("athena", elsewhere);
            vm.expectRevert(GaiaNames.NotYourName.selector);
            names.release("athena");
            vm.stopPrank();
        }
        assertEq(answer("athena"), athena);
        assertEq(answer("ares"), ares);

        vm.expectEmit(address(names));
        emit IAddrResolver.AddrChanged(nodeOf("athena"), elsewhere);
        vm.prank(athena);
        names.point("athena", elsewhere);
        assertEq(answer("athena"), elsewhere);
        vm.prank(athena);
        names.point("athena", athena);
        assertEq(answer("athena"), athena);
    }

    function test_AStaleChangeDoesNotReachTheNextName() public {
        claimAs(athena, "athena");
        claimAs(athena, "minerva");
        string[3] memory wrong = ["athena", "nobody", ""];
        vm.startPrank(athena);
        for (uint256 i; i < wrong.length; i++) {
            vm.expectRevert(GaiaNames.NotYourName.selector);
            names.point(wrong[i], elsewhere);
            vm.expectRevert(GaiaNames.NotYourName.selector);
            names.release(wrong[i]);
        }
        assertEq(answer("minerva"), athena);
    }

    function test_AWalletHasOneName() public {
        claimAs(athena, "athena", elsewhere);
        vm.expectEmit(address(names));
        emit GaiaNames.Released(nodeOf("athena"), athena, "athena");
        claimAs(athena, "minerva");
        assertEq(answer("athena"), address(0));
        assertEq(answer("minerva"), athena);
        assertEq(names.labelOf(athena), "minerva");
        claimAs(ares, "athena");
        // The old target does not come along.
        assertEq(answer("athena"), ares);
    }

    function test_ClaimingTheSameNameAgainOnlyMovesItsTarget() public {
        claimAs(athena, "athena");
        claimAs(athena, "athena", elsewhere);
        assertEq(answer("athena"), elsewhere);
        assertEq(names.labelOf(athena), "athena");
    }

    function test_Release() public {
        claimAs(athena, "athena", elsewhere);
        vm.expectEmit(address(names));
        emit GaiaNames.Released(nodeOf("athena"), athena, "athena");
        vm.expectEmit(address(names));
        emit IAddrResolver.AddrChanged(nodeOf("athena"), address(0));
        vm.prank(athena);
        names.release("athena");
        assertEq(answer("athena"), address(0));
        assertEq(names.labelOf(athena), "");
        (address holder, address target, bool live) = names.recordOf(nodeOf("athena"));
        assertEq(holder, address(0));
        assertEq(target, address(0));
        assertFalse(live);
        claimAs(ares, "athena");
        assertEq(answer("athena"), ares);
    }

    function test_EveryChangeIsAnnounced() public {
        expectAnnounced("athena", athena);
        claimAs(athena, "athena");

        expectAnnounced("athena", elsewhere);
        vm.prank(athena);
        names.point("athena", elsewhere);

        // Another name in its place.
        expectAnnounced("athena", address(0));
        expectAnnounced("minerva", athena);
        claimAs(athena, "minerva");

        // Someone takes it over, and leaves a name of their own.
        claimAs(ares, "ares");
        sellGod(athena, 0, mortal);
        expectAnnounced("minerva", address(0));
        expectAnnounced("ares", address(0));
        expectAnnounced("minerva", ares);
        claimAs(ares, "minerva");

        expectAnnounced("minerva", address(0));
        vm.prank(ares);
        names.release("minerva");
    }

    // Selling every god

    function test_NameAnswersNothingOnceEveryGodIsSold() public {
        uint256 second = gods.mint(athena);
        claimAs(athena, "athena", elsewhere);
        vm.prank(athena);
        gods.transferFrom(athena, mortal, second);
        assertEq(answer("athena"), elsewhere);

        sellGod(athena, 0, mortal);
        assertEq(answer("athena"), address(0));
        assertEq(answerOn("athena", ETHEREUM), "");
        assertEq(answerOn("athena", BASE), "");
        (address holder, address target, bool live) = names.recordOf(nodeOf("athena"));
        assertEq(holder, athena);
        assertEq(target, elsewhere);
        assertFalse(live);
    }

    function test_OthersClaimTheNameAtOnceAndForGood() public {
        claimAs(athena, "athena", elsewhere);
        sellGod(athena, 0, mortal);
        claimAs(ares, "athena");
        assertEq(answer("athena"), ares);
        assertEq(names.labelOf(athena), "");

        // The last holder buys a god again.
        gods.mint(athena);
        assertEq(answer("athena"), ares);
        vm.startPrank(athena);
        vm.expectRevert(GaiaNames.NotYourName.selector);
        names.point("athena", athena);
        vm.expectRevert(GaiaNames.NotYourName.selector);
        names.release("athena");
    }

    function test_NameComesBackWithAGodWhenNobodyClaimedIt() public {
        claimAs(athena, "athena", elsewhere);
        sellGod(athena, 0, mortal);
        gods.mint(athena);
        assertEq(answer("athena"), elsewhere);
    }

    // What clients see

    function test_KeyHoldersHaveOneAddressOnEveryEvmChain() public {
        claimAs(athena, "athena");
        assertEq(answerOn("athena", BASE), abi.encodePacked(athena));
        assertEq(answerOn("athena", ANY_EVM_CHAIN), abi.encodePacked(athena));
        assertEq(answerOn("athena", type(uint32).max), abi.encodePacked(athena));
        // Bitcoin, Solana, and numbers just outside the range of EVM chains.
        assertEq(answerOn("athena", 0), "");
        assertEq(answerOn("athena", 501), "");
        assertEq(answerOn("athena", ANY_EVM_CHAIN - 1), "");
        assertEq(answerOn("athena", uint256(type(uint32).max) + 1), "");
        assertEq(answerOn("athena", type(uint256).max), "");
    }

    function test_ContractsAnswerForEthereumOnly() public {
        address safe = address(new RootResolver(gaia));
        expectAnnounced("athena", safe, "");
        claimAs(athena, "athena", safe);
        assertEq(answer("athena"), safe);
        assertEq(answerOn("athena", ETHEREUM), abi.encodePacked(safe));
        assertEq(answerOn("athena", BASE), "");
        assertEq(answerOn("athena", ANY_EVM_CHAIN), "");
    }

    /// @dev No event tells of this: nobody calls the contract of the names.
    function test_AContractThatComesLaterAnswersForEthereumOnly() public {
        bytes memory code = bytes.concat(type(RootResolver).creationCode, abi.encode(gaia));
        address safe = vm.computeCreate2Address(0, keccak256(code), address(this));
        expectAnnounced("athena", safe);
        claimAs(athena, "athena", safe);
        assertEq(answerOn("athena", BASE), abi.encodePacked(safe));

        assertEq(address(new RootResolver{salt: 0}(gaia)), safe);
        assertEq(answer("athena"), safe);
        assertEq(answerOn("athena", ETHEREUM), abi.encodePacked(safe));
        assertEq(answerOn("athena", BASE), "");
        assertEq(answerOn("athena", ANY_EVM_CHAIN), "");
    }

    function test_WalletsWithBorrowedCodeStillHaveTheirKey() public {
        vm.etch(athena, abi.encodePacked(hex"ef0100", address(gods)));
        claimAs(athena, "athena");
        assertEq(answerOn("athena", BASE), abi.encodePacked(athena));
    }

    function test_ContractWalletsCanHoldNames() public {
        address safe = address(new RootResolver(gaia));
        gods.mint(safe);
        claimAs(safe, "olympus");
        assertEq(answer("olympus"), safe);
    }

    function test_OtherRecordsAreEmptyOrUnsupported() public {
        claimAs(athena, "athena");
        bytes32 node = nodeOf("athena");
        assertEq(
            abi.decode(
                ask("athena", abi.encodeWithSignature("text(bytes32,string)", node, "avatar")),
                (string)
            ),
            ""
        );
        assertEq(
            abi.decode(
                ask("athena", abi.encodeWithSignature("contenthash(bytes32)", node)), (bytes)
            ),
            ""
        );
        // pubkey(bytes32)
        vm.expectRevert(
            abi.encodeWithSelector(
                GaiaNames.UnsupportedResolverProfile.selector, bytes4(0xc8690233)
            )
        );
        ask("athena", abi.encodeWithSignature("pubkey(bytes32)", node));
    }

    function test_NamesBelowANameAnswerNothing() public {
        claimAs(athena, "athena");
        bytes32 below = keccak256(abi.encodePacked(nodeOf("athena"), keccak256("shield")));
        assertEq(names.addr(below), address(0));
        assertEq(names.addr(below, ETHEREUM), "");
    }

    function test_GaiaKeepsItsOwnRecords() public {
        assertEq(names.addr(root), gaia);
        assertEq(names.addr(root, ETHEREUM), abi.encodePacked(gaia));
        bytes memory wire = hex"0c6761696170726f746f636f6c0365746800";
        assertEq(
            abi.decode(
                names.resolve(wire, abi.encodeWithSelector(IAddrResolver.addr.selector, root)),
                (address)
            ),
            gaia
        );
        assertEq(
            abi.decode(
                names.resolve(
                    wire, abi.encodeWithSelector(IAddressResolver.addr.selector, root, ETHEREUM)
                ),
                (bytes)
            ),
            abi.encodePacked(gaia)
        );
        assertEq(
            abi.decode(
                names.resolve(wire, abi.encodeWithSignature("text(bytes32,string)", root, "url")),
                (string)
            ),
            "the url of Gaia"
        );
        vm.expectRevert(RootResolver.NotThisOne.selector);
        names.resolve(wire, abi.encodeWithSignature("contenthash(bytes32)", root));
    }

    function test_SupportsInterface() public view {
        assertTrue(names.supportsInterface(0x01ffc9a7));
        assertTrue(names.supportsInterface(0x9061b923));
        assertTrue(names.supportsInterface(0x3b3b57de));
        assertTrue(names.supportsInterface(0xf1cb7e06));
        assertFalse(names.supportsInterface(0xffffffff));
    }

    // The owner

    function test_ANewSignerReplacesTheOld() public {
        claimAs(athena, "athena");
        (address newApi, uint256 newKey) = makeAddrAndKey("new api");
        vm.expectEmit(address(names));
        emit GaiaNames.SignerChanged(newApi);
        vm.prank(gaia);
        names.setSigner(newApi);
        assertEq(answer("athena"), athena);

        uint256 deadline = block.timestamp;
        bytes memory old = voucherBy(apiKey, "ares", ares, deadline);
        bytes memory current = voucherBy(newKey, "ares", ares, deadline);
        vm.startPrank(ares);
        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        names.claim("ares", ares, deadline, old);
        names.claim("ares", ares, deadline, current);
        assertEq(answer("ares"), ares);
    }

    function test_WithoutASignerNobodyClaims() public {
        vm.prank(gaia);
        names.setSigner(address(0));
        uint256 deadline = block.timestamp;
        bytes memory voucher = voucherBy(apiKey, "athena", athena, deadline);
        vm.startPrank(athena);
        vm.expectRevert(GaiaNames.WrongVoucher.selector);
        names.claim("athena", athena, deadline, voucher);
        // A signature that recovers to no address at all.
        vm.expectRevert(ECDSA.ECDSAInvalidSignature.selector);
        names.claim("athena", athena, deadline, new bytes(65));
    }

    function test_OnlyTheOwnerChangesTheSigner() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, athena));
        vm.prank(athena);
        names.setSigner(athena);
    }

    function test_TheContractAlwaysHasAnOwner() public {
        vm.startPrank(gaia);
        vm.expectRevert(GaiaNames.OwnerNeeded.selector);
        names.renounceOwnership();
        // Nor does a mistyped address lose it: the new owner has to accept.
        names.transferOwnership(ares);
        assertEq(names.owner(), gaia);
        vm.stopPrank();
        vm.prank(ares);
        names.acceptOwnership();
        assertEq(names.owner(), ares);
    }

    // Anything at all

    function testFuzz_NoOtherSignatureCounts(bytes calldata junk, uint256 otherKey, uint256 bit)
        public
    {
        otherKey = boundPrivateKey(otherKey);
        vm.assume(otherKey != apiKey);
        uint256 deadline = block.timestamp;
        bytes memory changed = voucherBy(apiKey, "athena", athena, deadline);
        bit = bound(bit, 0, changed.length * 8 - 1);
        changed[bit / 8] ^= bytes1(uint8(2 ** (bit % 8)));
        bytes[3] memory forged =
            [bytes(junk), voucherBy(otherKey, "athena", athena, deadline), changed];
        for (uint256 i; i < forged.length; i++) {
            vm.expectRevert();
            vm.prank(athena);
            names.claim("athena", athena, deadline, forged[i]);
        }
    }

    function testFuzz_OnlyNamesThatAreThereAnswer(bytes32 node, uint256 coinType) public {
        vm.assume(node != root && node != nodeOf("athena"));
        claimAs(athena, "athena");
        assertEq(names.addr(node), address(0));
        assertEq(names.addr(node, coinType), "");
    }

    function testFuzz_AnyLabel(string calldata label, address target) public {
        vm.assume(bytes(label).length > 0 && bytes(label).length < 256 && target != address(0));
        claimAs(athena, label, target);
        assertEq(answer(label), target);
        assertEq(names.labelOf(athena), label);
        vm.prank(athena);
        names.release(label);
        assertEq(answer(label), address(0));
        assertEq(names.labelOf(athena), "");
        // Nothing of it stays in storage.
        bytes32 record = keccak256(abi.encode(nodeOf(label), uint256(5)));
        assertEq(vm.load(address(names), record), 0);
        assertEq(vm.load(address(names), bytes32(uint256(record) + 1)), 0);
        assertEq(vm.load(address(names), keccak256(abi.encode(athena, uint256(6)))), 0);
    }
}
