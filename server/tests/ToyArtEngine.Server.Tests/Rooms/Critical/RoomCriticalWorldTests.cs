using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;
using Xunit;
using static ToyArtEngine.Server.Tests.RoomCritical.CriticalRoomKit;
using CriticalParams = ToyArtEngine.Protocol.CriticalParams;

namespace ToyArtEngine.Server.Tests.RoomCritical;

/// <summary>
/// M12 contract §10.2, §10.5: Rule Handlers query terrain heights, layout cells and Gameplay
/// Objects of the Room's Critical Data in World space, and the largest <c>CriticalData</c> a Room
/// can build stays a valid, encodable message.
/// </summary>
public sealed class RoomCriticalWorldTests
{
    [Fact]
    public void HeightsAreSampledBilinearlyInsideTheLevelsChunkOnly()
    {
        var terrain = Terrain(samples: 3, baseMm: -1000, stepMm: 10, (x, z) => (ushort)((x * 100) + (z * 10)));
        var world = new RoomCriticalWorld(4, new ChunkKey(1, -1), Result(Step("terrain", "terrain", terrain)));

        Assert.Equal(4u, world.Revision);
        Assert.True(world.TryGetHeight(64, -64, out var corner)); // Chunk (1, -1) starts at x 64, z -64.
        Assert.Equal(-1.0, corner, 6);
        Assert.True(world.TryGetHeight(64 + 16, -64 + 32, out var middle)); // Half a sample along x, one along z.
        Assert.Equal((-1000 + ((50 + 10) * 10)) / 1000.0, middle, 6);
        Assert.True(world.TryGetHeight(128, 0, out var far));
        Assert.Equal((-1000 + ((200 + 20) * 10)) / 1000.0, far, 6);
        Assert.False(world.TryGetHeight(10, 10, out _)); // Another Chunk.
    }

    [Fact]
    public void LayoutCellsAreFoundFromTheirOrigin()
    {
        var layout = new LayoutData
        {
            CellMm = 2000,
            Columns = 2,
            Rows = 2,
            OriginXMm = 4000,
            OriginZMm = 0,
            Cells = [1, 2, 3, 4],
            Rooms = [],
            FloorKit = "",
            WallKit = "",
        };
        var world = new RoomCriticalWorld(1, default, Result(Step("layout", "layout", layout)));

        Assert.True(world.TryGetLayoutCell(4.5, 0.5, out var floor));
        Assert.True(world.TryGetLayoutCell(7.9, 3.9, out var door));
        Assert.Equal(((byte)1, (byte)4), (floor, door));
        Assert.False(world.TryGetLayoutCell(3.9, 0.5, out _));
        Assert.False(world.TryGetLayoutCell(4.5, 4.1, out _));
        Assert.False(world.TryGetHeight(4.5, 0.5, out _));
    }

    [Fact]
    public void ObjectsComeInStepThenIdOrder()
    {
        var world = new RoomCriticalWorld(1, default, Result(
            Placements(Object(5, "rock", 0, 0, 0), Object(2, "tree", 0, 0, 0)),
            Placements(Object(1, "chest", 0, 0, 0))));

        Assert.Equal([(2u, "tree"), (5u, "rock"), (1u, "chest")], world.Objects.Select(entry => (entry.Id, entry.Type)));
    }

    [Fact]
    public void TheLargestCriticalDataIsAValidEncodableMessage()
    {
        // Realtime:MaxMessageBytes bounds what clients send (SEC-03); CriticalData travels from the
        // server, so its bound is the protocol's: 16 outputs of at most 64 KB each.
        var payload = new byte[GenerationOptions.MaxPayloadLimit];
        var data = new CriticalData
        {
            WorldId = "level.yard",
            Level = "level.yard",
            Revision = uint.MaxValue,
            Recipe = new string('r', 128),
            Outputs = [.. Enumerable.Range(0, Room.MaxCriticalSteps).Select(index => new CriticalOutput
            {
                StepId = new string('s', 32),
                Generator = new string('g', 64),
                GeneratorVersion = 1,
                Seed = uint.MaxValue,
                DataTag = 202,
                Payload = payload,
            })],
        };

        Assert.Null(ProtocolValidation.Validate(data));
        var bytes = RealtimeCodec.Encode(RealtimeEncoding.MessagePack, data);
        Assert.InRange(bytes.Length, Room.MaxCriticalSteps * GenerationOptions.MaxPayloadLimit, (Room.MaxCriticalSteps * GenerationOptions.MaxPayloadLimit) + 8192);
        Assert.True(bytes.Length > new ToyArtOptions().Realtime.MaxMessageBytes, "Server messages are not bound by the client message limit.");
    }

    [Fact]
    public void APreviewWithManyOverridesFitsTheClientMessageLimit()
    {
        var overrides = Enumerable.Range(0, 256).Select(index => new CriticalOverride { Key = $"terrain.param{index}", Json = "123.456" }).ToArray();
        var message = new CriticalParams { RequestId = 1, Level = "level.yard", Recipe = new LevelRecipeSetting { Name = "yard.sample", Seed = 1, Overrides = overrides } };

        Assert.True(RealtimeCodec.Encode(RealtimeEncoding.MessagePack, message).Length <= new ToyArtOptions().Realtime.MaxMessageBytes);
    }

    private static CriticalChunkResult Result(params CriticalStepResult[] steps) => new(default, "yard.sample", steps, 0, TimeSpan.Zero);

    private static TerrainData Terrain(int samples, int baseMm, int stepMm, Func<int, int, ushort> height)
    {
        var heights = new byte[samples * samples * 2];
        for (var z = 0; z < samples; z++)
        {
            for (var x = 0; x < samples; x++)
            {
                BinaryPrimitives.WriteUInt16LittleEndian(heights.AsSpan(((z * samples) + x) * 2), height(x, z));
            }
        }

        return new TerrainData { Samples = samples, BaseMm = baseMm, StepMm = stepMm, Heights = heights, Materials = new byte[samples * samples], MaterialNames = ["felt"] };
    }
}
