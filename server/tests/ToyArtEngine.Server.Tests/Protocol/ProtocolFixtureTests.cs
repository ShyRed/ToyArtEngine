using System.Text.Json;
using System.Text.Json.Nodes;
using ToyArtEngine.Protocol;
using Xunit;

namespace ToyArtEngine.Server.Tests.Protocol;

/// <summary>
/// QA-06 on the C# side (M09 contract §3.4): every case of the generated
/// <c>schemas/fixtures/protocol/messages.json</c> decodes with <see cref="ProtocolCodec"/>, encodes
/// back to the same bytes, and writes the same JSON form; the JSON form reads back to the same
/// bytes. Plus the appended-field compatibility cases and the decode limits (SEC-03).
/// </summary>
public sealed class ProtocolFixtureTests
{
    private static readonly Lazy<JsonNode> Fixture = new(() =>
        JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TestData", "protocol-messages.json")))!);

    private static readonly ProtocolLimits Limits = ProtocolLimits.ServerDefault;

    public static TheoryData<string> CaseNames()
    {
        var data = new TheoryData<string>();
        foreach (var item in Fixture.Value["cases"]!.AsArray())
        {
            data.Add(item!["name"]!.GetValue<string>());
        }

        return data;
    }

    private static JsonNode Case(string name) =>
        Fixture.Value["cases"]!.AsArray().Single(item => item!["name"]!.GetValue<string>() == name)!;

    private static byte[] FromHex(string hex) =>
        hex.Split(' ').Select(pair => Convert.ToByte(pair, 16)).ToArray();

    [Fact]
    public void FixturesAreOfThisProtocolVersion()
    {
        Assert.Equal(ProtocolInfo.Version, Fixture.Value["protocolVersion"]!.GetValue<int>());
        Assert.Equal(60, Fixture.Value["cases"]!.AsArray().Count);
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void CaseDecodesEncodesAndWritesTheSameJson(string name)
    {
        var fixture = Case(name);
        var bytes = FromHex(fixture["msgpack"]!.GetValue<string>());

        var message = ProtocolCodec.Decode(bytes, Limits);

        Assert.Equal(fixture["id"]!.GetValue<int>(), message.MessageId);
        Assert.Equal(bytes, ProtocolCodec.Encode(message));
        var written = JsonNode.Parse(ProtocolJson.Write(message));
        Assert.True(JsonNode.DeepEquals(fixture["json"], written), $"{name}: {written}");
    }

    [Theory]
    [MemberData(nameof(CaseNames))]
    public void CaseJsonReadsToTheSameBytes(string name)
    {
        var fixture = Case(name);

        var message = ProtocolJson.Read(fixture["json"]!.ToJsonString(), Limits);

        Assert.Equal(FromHex(fixture["msgpack"]!.GetValue<string>()), ProtocolCodec.Encode(message));
    }

    [Fact]
    public void TwoExtraTrailingElementsAreSkipped()
    {
        // RoomJoined has 10 fields (fixarray 0x9a at byte 2); append an int and a nested array.
        var bytes = FromHex(Case("RoomJoined")["msgpack"]!.GetValue<string>());
        Assert.Equal(0x9a, bytes[2]);
        var longer = bytes.ToArray();
        longer[2] = 0x9c;
        longer = [.. longer, 0x05, 0x92, 0x01, 0xA1, 0x78];

        var message = ProtocolCodec.Decode(longer, Limits);

        Assert.Equal(bytes, ProtocolCodec.Encode(message));
    }

    [Fact]
    public void AMissingLastFieldGetsItsDefault()
    {
        // RoomRefused [requestId 7, reason full, code ""]: drop the last field.
        var full = ProtocolCodec.Encode(new RoomRefused { RequestId = 7, Reason = RoomRefusalReason.Full, Code = "" });
        Assert.Equal(new byte[] { 0x92, 0x0C, 0x93, 0x07, 0x01, 0xA0 }, full);
        byte[] shorter = [0x92, 0x0C, 0x92, 0x07, 0x01];

        var message = Assert.IsType<RoomRefused>(ProtocolCodec.Decode(shorter, Limits));

        Assert.Equal(7u, message.RequestId);
        Assert.Equal(RoomRefusalReason.Full, message.Reason);
        Assert.Equal("", message.Code);

        // Pong without serverTimeMs: 0.
        var pong = Assert.IsType<Pong>(ProtocolCodec.Decode(new byte[] { 0x92, 0x02, 0x91, 0x05 }, Limits));
        Assert.Equal(0, pong.ServerTimeMs);
    }

    [Fact]
    public void AMissingRequiredStructIsRejected()
    {
        // Correction [netId 1, clientSeq 2, reason speed] without transform and velocity.
        var error = Assert.Throws<ProtocolMessageException>(
            () => ProtocolCodec.Decode(new byte[] { 0x92, 0x11, 0x93, 0x01, 0x02, 0x00 }, Limits));
        Assert.Equal("Correction.transform", error.Path);
    }

    [Theory]
    [InlineData("92 cd 27 0f 90", "")] // unknown id 9999
    [InlineData("93 01 91 05 00", "")] // envelope of three
    [InlineData("92 01 91 05 00", "")] // trailing byte
    [InlineData("92 0c 93 01 09 a0", "RoomRefused.reason")] // enum value 9
    [InlineData("92 0f 98 00 00 c2 00 90 90 90 92 01 00", "Snapshot.despawns[1]")] // net id 0
    [InlineData("92 01 91 a1 78", "Ping")] // a string where an int64 is expected
    [InlineData("92 01 c7 01 00 00", "")] // an extension type
    public void MalformedMessagesAreRejectedWithThePath(string hex, string path)
    {
        var error = Assert.Throws<ProtocolMessageException>(() => ProtocolCodec.Decode(FromHex(hex), Limits));
        Assert.Equal(path, error.Path);
    }

    [Fact]
    public void TheByteLimitIsCheckedBeforeDecoding()
    {
        var error = Assert.Throws<ProtocolMessageException>(
            () => ProtocolCodec.Decode(new byte[] { 0x92, 0x01, 0x91, 0x05 }, new ProtocolLimits(3, 12)));
        Assert.Contains("exceed the limit of 3", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void NestingDeeperThanTheLimitIsRejectedEvenInSkippedFields()
    {
        // Ping with an extra trailing field nested 13 levels deep in total (envelope included).
        var bytes = new List<byte> { 0x92, 0x01, 0x93, 0x05, 0x00 };
        bytes.AddRange(Enumerable.Repeat((byte)0x91, 11));
        bytes.Add(0x01);
        Assert.Throws<ProtocolMessageException>(() => ProtocolCodec.Decode(bytes.ToArray(), ProtocolLimits.ServerDefault));

        // Twelve levels are allowed.
        bytes.RemoveAt(5);
        Assert.IsType<Ping>(ProtocolCodec.Decode(bytes.ToArray(), ProtocolLimits.ServerDefault));
    }

    [Fact]
    public void JsonIsLimitedAndValidatedToo()
    {
        Assert.Throws<ProtocolMessageException>(
            () => ProtocolJson.Read("""{"type":"Ping","data":{"x":[[[1]]]}}""", new ProtocolLimits(1000, 3)));
        var unknown = Assert.Throws<ProtocolMessageException>(() => ProtocolJson.Read("""{"type":"Nope"}""", Limits));
        Assert.Equal("type", unknown.Path);
        var wrong = Assert.Throws<ProtocolMessageException>(
            () => ProtocolJson.Read("""{"type":"RoomRefused","data":{"reason":"gone"}}""", Limits));
        Assert.Equal("RoomRefused.reason", wrong.Path);
        var ping = Assert.IsType<Ping>(ProtocolJson.Read("""{"type":"Ping","data":{"extra":true}}""", Limits));
        Assert.Equal(0, ping.ClientTimeMs);
    }

    [Fact]
    public void ValidationNamesTheFieldAndRule()
    {
        var update = new OwnedUpdate
        {
            ClientSeq = 1,
            PlayerId = 1,
            Entities =
            [
                new OwnedEntityState
                {
                    NetId = 1,
                    Transform = new NetTransform(),
                    Velocity = new NetVector(),
                    Components = [new ComponentBlob { ComponentId = 5000, Data = [] }],
                },
            ],
        };

        Assert.Equal(
            "OwnedUpdate.entities[0].components[0].componentId: 5000 is outside 1..4096",
            ProtocolValidation.Validate(update));
        var error = Assert.Throws<ProtocolMessageException>(() => ProtocolCodec.Encode(update));
        Assert.Equal("OwnedUpdate.entities[0].components[0].componentId", error.Path);

        update.Entities[0].Components[0].ComponentId = 1;
        Assert.Null(ProtocolValidation.Validate(update));
        Assert.Equal(
            "RoomRefused.code: string of 17 characters exceeds 16",
            ProtocolValidation.Validate(new RoomRefused { Code = new string('x', 17) }));
        Assert.Equal(
            "Ping.clientTimeMs: 9007199254740992 is outside -9007199254740991..9007199254740991",
            ProtocolValidation.Validate(new Ping { ClientTimeMs = 9007199254740992 }));
    }

    [Fact]
    public void ProtocolInfoDescribesTheSchema()
    {
        Assert.Equal(2, ProtocolInfo.Version);
        Assert.Equal(16, ProtocolInfo.SchemaHash.Length);
        Assert.Equal(ProtocolDirection.ToServer, ProtocolInfo.DirectionOf(MessageIds.Hello));
        Assert.Equal(ProtocolDirection.ToClient, ProtocolInfo.DirectionOf(MessageIds.Snapshot));
        Assert.Equal("OwnedUpdate", ProtocolInfo.NameOf(16));
        Assert.Null(ProtocolInfo.NameOf(9999));
        Assert.Throws<ArgumentOutOfRangeException>(() => ProtocolInfo.DirectionOf(9999));
    }
}
