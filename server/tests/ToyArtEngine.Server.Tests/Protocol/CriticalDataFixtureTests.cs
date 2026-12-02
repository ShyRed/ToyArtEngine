using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using Xunit;

namespace ToyArtEngine.Server.Tests.Protocol;

/// <summary>
/// M12 contract §3.3 and §11.2: the C# half of the Critical Data fixture
/// (<c>packages/net/src/critical/testdata/critical-data.json</c>, written by the TS side) decodes with
/// the generated protocol and <see cref="CriticalPayload.Decode"/> into the expected wire values and
/// encodes back to the same bytes; a Game's <c>criticalData()</c> types are registered by
/// <c>AddGameProtocol</c>, so <see cref="CriticalPayload.From{T}"/> finds them.
/// </summary>
public sealed class CriticalDataFixtureTests
{
    private static readonly Lazy<JsonNode> Fixture = new(() =>
        JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TestData", "critical-data.json")))!);

    [Fact]
    public void TheFixtureMessageDecodesAndEncodesToTheSameBytes()
    {
        var bytes = FromHex(Fixture.Value["msgpack"]!.GetValue<string>());

        var message = Assert.IsType<CriticalData>(ProtocolCodec.Decode(bytes, ProtocolLimits.ServerDefault));

        Assert.Equal(bytes, ProtocolCodec.Encode(message));
        var expected = Fixture.Value["expected"]!;
        Assert.Equal(expected["level"]!.GetValue<string>(), message.Level);
        Assert.Equal(-1, message.ChunkX);
        Assert.Equal(2, message.ChunkZ);
        Assert.Equal(3u, message.Revision);
        Assert.Equal(["terrain", "layout", "placements"], message.Outputs.Select(output => output.StepId));
    }

    [Fact]
    public void TheBuiltInPayloadsDecodeToTheExpectedWireValues()
    {
        var message = (CriticalData)ProtocolCodec.Decode(FromHex(Fixture.Value["msgpack"]!.GetValue<string>()), ProtocolLimits.ServerDefault);
        var expected = Fixture.Value["expected"]!;

        var terrain = Payload(message.Outputs[0]).As<TerrainData>();
        Assert.Equal(-500, terrain.BaseMm);
        Assert.Equal(1, terrain.StepMm);
        Assert.Equal(["grass", "soil", "sand"], terrain.MaterialNames);
        var heightsMm = Enumerable.Range(0, 9)
            .Select(i => terrain.BaseMm + BitConverter.ToUInt16(terrain.Heights, i * 2) * terrain.StepMm);
        Assert.Equal(expected["terrain"]!["heights"]!.AsArray().Select(h => (int)Math.Round(h!.GetValue<double>() * 1000)), heightsMm);

        var layout = Payload(message.Outputs[1]).As<LayoutData>();
        Assert.Equal(4000, layout.CellMm);
        Assert.Equal([3, 4, 3, 1, 1, 0], layout.Cells.Select(cell => (int)cell));
        Assert.Equal("start", Assert.Single(layout.Rooms).Kind);

        var placements = Payload(message.Outputs[2]).As<PlacementData>();
        Assert.Equal(["spawnPoint", "tree", "chest"], placements.Objects.Select(o => o.Type));
        Assert.Equal(90000, placements.Objects[0].YawMdeg);
        Assert.Equal(ProxyKind.Capsule, placements.Objects[1].Proxy.Kind);
        Assert.Equal(3000, placements.Objects[1].Proxy.YMm);
        Assert.Equal("loot.chest-small", placements.Objects[2].Loot);
    }

    [Fact]
    public void AddGameProtocolRegistersTheGamesCriticalDataTypes()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.AddToyArtEngine().AddGameProtocol(GameProtocol.Instance);
        var field = new MarbleField { Cells = [1, 2], Marbles = [new TablePoint { X = 1, Z = 2 }], Label = "row" };

        var payload = CriticalPayload.From(field);
        var decoded = CriticalPayload.Decode(10300, payload.Bytes);

        Assert.Equal(10300, payload.DataTag);
        Assert.Equal("row", decoded.As<MarbleField>().Label);
        Assert.Equal(payload.Hash, decoded.Hash);
        Assert.Contains(GameProtocol.Instance.Tags, tag => tag is { Tag: 10300, Kind: "criticalData", Name: "MarbleField" });
    }

    private static CriticalPayload Payload(CriticalOutput output) =>
        CriticalPayload.Decode(output.DataTag, output.Payload);

    private static byte[] FromHex(string hex) =>
        hex.Split(' ').Select(part => Convert.ToByte(part, 16)).ToArray();
}
