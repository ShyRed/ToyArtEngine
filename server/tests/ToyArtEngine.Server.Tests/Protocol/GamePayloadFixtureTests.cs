using System.Text;
using System.Text.Json.Nodes;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using Xunit;

namespace ToyArtEngine.Server.Tests.Protocol;

/// <summary>
/// The C# half of the Game payload fixture (M10 contract §16.2): the checked-in
/// <c>TestGameProtocol.g.cs</c> (generated from <c>packages/protocol/testdata/test_game_schema.ts</c>)
/// decodes every case of <c>schemas/fixtures/protocol/game-payloads.json</c> and encodes it back to the
/// same bytes the TS side writes; server Component blobs (the client's <c>encodeValue</c> map form)
/// read with unknown keys skipped. Plus the generated descriptors, limits, paths and data tables.
/// </summary>
public sealed class GamePayloadFixtureTests
{
    private static readonly Lazy<JsonNode> Fixture = new(() =>
        JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TestData", "game-payloads.json")))!);

    private static readonly int[] GameTags = [10001, 10002, 10100, 10200, 10300];

    private static readonly int[] EngineTags = [100, 101, 110, 111, 112, 113, 114, 115, 116, 117, 118, 150, 151, 152, 153, 154, 155, 160, 200, 201, 202, 203];

    private static readonly Dictionary<string, (Func<byte[], object> Decode, Func<object, byte[]> Encode)> Codecs = new()
    {
        ["CollectMarbleRequest"] = Of(GameProtocol.CollectMarble.Request),
        ["CollectMarbleResult"] = Of(GameProtocol.CollectMarble.Result),
        ["StoreBlobRequest"] = Of(GameProtocol.StoreBlob.Request),
        ["StoreBlobResult"] = Of(GameProtocol.StoreBlob.Result),
        ["MarbleCollectedEvent"] = Of(GameProtocol.MarbleCollected.Payload),
        ["BumpMessage"] = Of(GameProtocol.Bump.Payload),
        ["ItemDef"] = Of(GameProtocol.ItemDefCodec),
        ["TablePoint"] = Of(GameProtocol.TablePointCodec),
        ["MarbleField"] = Of(GameProtocol.MarbleFieldCodec),
    };

    public static TheoryData<string> PayloadCases()
    {
        var data = new TheoryData<string>();
        foreach (var item in Fixture.Value["cases"]!.AsArray())
        {
            if (item!["kind"]!.GetValue<string>() != "serverComponent")
            {
                data.Add(item["name"]!.GetValue<string>());
            }
        }

        return data;
    }

    [Theory]
    [MemberData(nameof(PayloadCases))]
    public void EveryPayloadDecodesAndEncodesToTheSameBytes(string name)
    {
        var fixture = Case(name);
        var bytes = FromHex(fixture["msgpack"]!.GetValue<string>());
        var codec = Codecs[fixture["type"]!.GetValue<string>()];

        var value = codec.Decode(bytes);

        Assert.Equal(bytes, codec.Encode(value));
    }

    [Fact]
    public void DecodedValuesMatchTheJsonForm()
    {
        var request = GameProtocol.CollectMarble.Request.Decode(Bytes("CollectMarble.request"));
        var json = Case("CollectMarble.request")["json"]!;
        Assert.Equal(json["stableId"]!.GetValue<string>(), request.StableId);
        Assert.NotNull(request.At);
        Assert.Equal(json["at"]!["x"]!.GetValue<float>(), request.At!.X);

        var empty = GameProtocol.CollectMarble.Request.Decode(Bytes("CollectMarble.request.empty"));
        Assert.Null(empty.At);

        var blob = GameProtocol.StoreBlob.Request.Decode(Bytes("StoreBlob.request"));
        Assert.Equal(Convert.FromBase64String(Case("StoreBlob.request")["json"]!["data"]!.GetValue<string>()), blob.Data);
        Assert.Equal(2, blob.Points.Length);

        var item = GameProtocol.ItemDefCodec.Decode(Bytes("ItemDef"));
        Assert.Equal(Enum.Parse<ToyColor>(Case("ItemDef")["json"]!["color"]!.GetValue<string>(), ignoreCase: true), item.Color);
    }

    [Fact]
    public void ServerComponentBlobsReadByFieldNameAndSkipUnknownKeys()
    {
        var full = GameProtocol.WindUpComponent.Decode(Bytes("windUp.blob"));
        var json = Case("windUp.blob")["json"]!;
        Assert.Equal(json["turns"]!.GetValue<int>(), full.Turns);
        Assert.Equal(json["speed"]!.GetValue<float>(), full.Speed);
        Assert.Equal(json["label"]!.GetValue<string>(), full.Label);
        Assert.Equal(json["locked"]!.GetValue<bool>(), full.Locked);

        var empty = GameProtocol.WindUpComponent.Decode(Bytes("windUp.blob.empty"));
        Assert.Null(empty.Label);
    }

    [Fact]
    public void TheProtocolListsItsTagsVersionAndHash()
    {
        var protocol = GameProtocol.Instance;
        Assert.IsAssignableFrom<IGameProtocol>(protocol);
        Assert.Equal(1, protocol.ProtocolVersion);
        Assert.Equal(16, protocol.SchemaHash.Length);
        Assert.Equal(GameTags, protocol.Tags.Select(tag => tag.Tag));
        Assert.Equal(new GameTagInfo(10100, "entityMessage", "Bump"), protocol.Tags[2]);
        Assert.Equal(new GameErrorDef("TOY1001", "game.errors.notInReach"), GameProtocol.CollectMarbleErrors.NotInReach);
        Assert.Equal("table.items", GameProtocol.ItemsTable.AssetId);
        Assert.Equal("windUp", GameProtocol.WindUpComponent.Name);
    }

    [Fact]
    public void LimitBreachesNameTheFieldOnEncodeAndDecode()
    {
        var tooLong = new CollectMarbleRequest { StableId = new string('x', 129) };
        var encode = Assert.Throws<ProtocolMessageException>(() => GameProtocol.CollectMarble.Request.Encode(tooLong));
        Assert.Equal("stableId", encode.Path);

        var tooMany = new StoreBlobRequest { Seq = 1, Tags = ["a", "b", "c", "d", "e"] };
        Assert.Equal("tags", Assert.Throws<ProtocolMessageException>(() => GameProtocol.StoreBlob.Request.Encode(tooMany)).Path);
        var zeroSeq = new StoreBlobRequest { Seq = 0 };
        Assert.Equal("seq", Assert.Throws<ProtocolMessageException>(() => GameProtocol.StoreBlob.Request.Encode(zeroSeq)).Path);

        // A point inside the array with x as a string: the path goes through the index.
        var bytes = GameProtocol.StoreBlob.Request.Encode(new StoreBlobRequest { Seq = 1, Points = [new TablePoint()] });
        var broken = bytes.ToArray();
        var at = Array.IndexOf(broken, (byte)0x91); // The points array header (one item).
        Assert.True(at > 0);
        Assert.Equal(0xCA, broken[at + 2]);
        broken[at + 2] = 0xA4; // x (float32, 5 bytes) becomes a 4-character string of the same length.
        var decode = Assert.Throws<ProtocolMessageException>(() => GameProtocol.StoreBlob.Request.Decode(broken));
        Assert.StartsWith("points[0]", decode.Path, StringComparison.Ordinal);
    }

    [Fact]
    public void DecodeRefusesTrailingBytesDeepNestingAndExtensions()
    {
        var bytes = Bytes("Bump.payload");
        Assert.Throws<ProtocolMessageException>(() => GameProtocol.Bump.Payload.Decode(bytes.Append((byte)0x00).ToArray()));

        var deep = new List<byte> { 0x93, 0xCA, 0, 0, 0, 0, 0xCA, 0, 0, 0, 0 };
        deep.AddRange(Enumerable.Repeat((byte)0x91, 12));
        deep.Add(0x01);
        Assert.Throws<ProtocolMessageException>(() => GameProtocol.Bump.Payload.Decode(deep.ToArray(), maxDepth: 12));

        Assert.Throws<ProtocolMessageException>(() => GameProtocol.Bump.Payload.Decode(new byte[] { 0x92, 0xD4, 0x01, 0x00, 0x00 }));
        Assert.Throws<ProtocolMessageException>(() => GameProtocol.Bump.Payload.Decode(new byte[] { 0x92 }));
    }

    [Fact]
    public void DataTableRowsParseByKeyAndNameTheBrokenRow()
    {
        var registration = new DataTableRegistration<ItemDef>(GameProtocol.ItemsTable);
        var rows = registration.ParseRows(Encoding.UTF8.GetBytes(
            """{"type":"table","formatVersion":1,"id":"table.items","table":"items","rows":[{"id":"marble","nameKey":"items.marble","maxStack":99,"color":"blue","extra":[1]},{"id":"key","nameKey":"items.key","maxStack":1,"color":"red","icon":"k"}]}"""));
        Assert.Equal(2, rows.Count);
        Assert.Equal(ToyColor.Blue, rows["marble"].Color);
        Assert.Null(rows["marble"].Icon);
        Assert.Equal("k", rows["key"].Icon);

        var bad = Assert.Throws<ProtocolMessageException>(() => registration.ParseRows(Encoding.UTF8.GetBytes(
            """{"rows":[{"id":"a","nameKey":"n","maxStack":1,"color":"red"},{"id":"b","nameKey":"n","maxStack":1000,"color":"red"}]}""")));
        Assert.Equal("rows[1].maxStack", bad.Path);

        var duplicate = Assert.Throws<ProtocolMessageException>(() => registration.ParseRows(Encoding.UTF8.GetBytes(
            """{"rows":[{"id":"a","maxStack":1},{"id":"a","maxStack":1}]}""")));
        Assert.Equal("rows[1].id", duplicate.Path);

        var color = Assert.Throws<ProtocolMessageException>(() => registration.ParseRows(Encoding.UTF8.GetBytes(
            """{"rows":[{"id":"a","maxStack":1,"color":"purple"}]}""")));
        Assert.Equal("rows[0].color", color.Path);
        Assert.Throws<ProtocolMessageException>(() => registration.ParseRows(Encoding.UTF8.GetBytes("""{"type":"table"}""")));
    }

    [Fact]
    public void TheEngineBuiltInDescriptorsRoundTrip()
    {
        Assert.Equal(100, EngineActions.ChangeLevel.Tag);
        var request = new ChangeLevelRequest { Level = "level.next", Reason = LevelChangeReason.Restart };
        Assert.Equal(request, EngineActions.ChangeLevel.Request.Decode(EngineActions.ChangeLevel.Request.Encode(request)));

        var inventory = new InventoryChangedEvent { Revision = 3, Slots = [new InventorySlot { ItemId = "marble", Count = 2 }] };
        var decoded = EngineActions.InventoryChanged.Payload.Decode(EngineActions.InventoryChanged.Payload.Encode(inventory));
        Assert.Equal("marble", decoded.Slots[0].ItemId);
        Assert.Equal(EngineTags, EngineActions.Instance.Tags.Select(tag => tag.Tag));
    }

    private static (Func<byte[], object> Decode, Func<object, byte[]> Encode) Of<T>(PayloadCodec<T> codec) =>
        (bytes => codec.Decode(bytes)!, value => codec.Encode((T)value));

    private static JsonNode Case(string name) =>
        Fixture.Value["cases"]!.AsArray().Single(item => item!["name"]!.GetValue<string>() == name)!;

    private static byte[] Bytes(string name) => FromHex(Case(name)["msgpack"]!.GetValue<string>());

    private static byte[] FromHex(string hex) =>
        hex.Length == 0 ? [] : hex.Split(' ').Select(pair => Convert.ToByte(pair, 16)).ToArray();
}
