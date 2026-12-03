using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Tests.OpenWorld.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Requests;

/// <summary>M13 contract §3.3, §12.2, §12.3: full and low replies, resync, summaries and live ops to subscribers only.</summary>
public sealed class ChunkReplyTests
{
    private static readonly ChunkKey Edited = new(2, 1);

    [Fact]
    public async Task AFullWantGetsCriticalDataTheEditLayerAndASubscription()
    {
        await using var kit = KitWithEdits();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        client.Clear();

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Edited.X, Edited.Z));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any());

        var data = client.Messages.OfType<CriticalData>().Single(message => message.ChunkX == Edited.X && message.ChunkZ == Edited.Z);
        Assert.Equal((OpenWorldKit.World, OpenWorldKit.World, 1u), (data.WorldId, data.Level, data.Revision));
        Assert.Equal(OpenWorldKit.TerrainStep, Assert.Single(data.Outputs).StepId);
        var edits = client.Single<ChunkEdits>();
        Assert.Equal((false, 0u, 2u, 0u), (edits.Reset, edits.FromSeq, edits.LastSeq, edits.CompactedThrough));
        Assert.Equal([1u, 2u], edits.Ops.Select(op => op.Seq));
        Assert.Contains(Edited, room.Members.Values.Single().Subscriptions);
    }

    [Fact]
    public async Task AKnownRevisionAndSeqGetOnlyTheNewerOps()
    {
        await using var kit = KitWithEdits();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        client.Clear();

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Edited.X, Edited.Z, knownRevision: 1, knownEditSeq: 1));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkEdits>().Any());

        Assert.DoesNotContain(client.Messages.OfType<CriticalData>(), message => message.ChunkX == Edited.X && message.ChunkZ == Edited.Z);
        var edits = client.Single<ChunkEdits>();
        Assert.Equal((false, 1u, 2u), (edits.Reset, edits.FromSeq, edits.LastSeq));
        Assert.Equal([2u], edits.Ops.Select(op => op.Seq));
    }

    [Fact]
    public async Task ALowWantGetsASeventeenSampleSummaryWithTheTerrainEdits()
    {
        await using var kit = KitWithEdits();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(Edited.X, Edited.Z, ChunkDetail.Low));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkSummary>().Any());

        var summary = client.Single<ChunkSummary>();
        Assert.Equal((Edited.X, Edited.Z, 1u, 2u), (summary.ChunkX, summary.ChunkZ, summary.Revision, summary.EditSeq));
        Assert.Equal((OpenWorldKit.TerrainStep, "terrain", 1, 200), (summary.Terrain.StepId, summary.Terrain.Generator, summary.Terrain.GeneratorVersion, summary.Terrain.DataTag));
        var terrain = CriticalPayload.Decode(summary.Terrain.DataTag, summary.Terrain.Payload).As<TerrainData>();
        Assert.Equal(17, terrain.Samples);
        for (var row = 0; row < 17; row++)
        {
            for (var column = 0; column < 17; column++)
            {
                var source = (row * 4 * 65) + (column * 4);
                var delta = source == 0 ? 500 : source == (4 * 65) + 4 ? 750 : 0; // Two ops: +500 at 0 and 264, +250 at 264.
                Assert.Equal(OpenWorldKit.HeightMm(Edited, source) + delta, HeightMm(terrain, (row * 17) + column));
            }
        }

        Assert.Equal("sand", terrain.MaterialNames[terrain.Materials[0]]); // Painted by the first op.
        Assert.Equal("sand", terrain.MaterialNames[terrain.Materials[18]]); // Source sample (4, 4).
        Assert.Equal("grass", terrain.MaterialNames[terrain.Materials[17]]); // Source row 4 is even: generated grass.
        Assert.DoesNotContain(Edited, room.Members.Values.Single().Subscriptions);
    }

    [Fact]
    public async Task LiveOpsGoOnlyToSubscribers()
    {
        await using var kit = new OpenWorldKit();
        var subscriber = kit.Authority.Join(OpenWorldKit.World);
        var other = kit.Authority.Join(OpenWorldKit.World);
        var room = subscriber.Room;
        OpenWorldKit.Request(subscriber.Player, subscriber.Client, OpenWorldKit.Want(1, 0));
        await kit.Authority.TickUntilAsync(room, () => subscriber.Client.Messages.OfType<ChunkEdits>().Any());
        subscriber.Client.Clear();
        other.Client.Clear();

        var op = OpenWorldOps.Terrain(new ChunkKey(1, 0), 1, 100, "", 5);
        ((MemoryChunkEditLayers)room.ChunkLayers).Append(op);
        ((IOpenWorldChunks)room).Broadcast(new ChunkKey(1, 0), [op]);

        var sent = subscriber.Client.Single<EditOps>();
        Assert.False(sent.Full);
        Assert.Equal(1u, Assert.Single(sent.Ops).Seq);
        Assert.Empty(other.Client.Messages.OfType<EditOps>());
    }

    [Fact]
    public async Task AFailedGenerationAnswersCriticalUnavailableAndUnavailable()
    {
        await using var kit = new OpenWorldKit();
        var (player, client, room, _) = kit.Authority.Join(OpenWorldKit.World);
        kit.Provider.Fail = CriticalGenerationException.From(ServerErrors.InvalidLevelRecipe("yard.sample", ["broken"]));

        OpenWorldKit.Request(player, client, OpenWorldKit.Want(3, 3));
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<ChunkRefused>().Any());

        Assert.Contains(client.Messages.OfType<CriticalUnavailable>(), message => message.ChunkX == 3 && message.ChunkZ == 3);
        var refused = client.Single<ChunkRefused>();
        Assert.Equal((ChunkRefusalReason.Unavailable, ToyArtErrorCodes.InvalidLevelRecipe), (refused.Reason, refused.Code));
        Assert.False(room.ChunkSlots.ContainsKey(new ChunkKey(3, 3))); // The next want loads it again.
    }

    [Fact]
    public void TheSummaryTakesEveryFourthSampleOfEditedHeights()
    {
        var terrain = (TerrainData)OpenWorldKit.Terrain(new ChunkKey(0, 0)).Payload.Data;
        var generated = ChunkTerrain.HeightsMm(terrain);
        var edits = new TerrainEditSum(65, new int[65 * 65], new Dictionary<int, string> { [64] = "rock" });
        edits.HeightDeltasMm[64] = -2000;

        var summary = ChunkTerrain.Summary(terrain, ChunkTerrain.Edited(generated, 65, edits), edits);

        Assert.Equal(17, summary.Samples);
        Assert.Equal(generated[64] - 2000, HeightMm(summary, 16));
        Assert.Equal(generated[64 * 65], HeightMm(summary, 16 * 17));
        Assert.Equal("rock", summary.MaterialNames[summary.Materials[16]]);
        Assert.Equal(64.0 * 65 / 1000, ChunkTerrain.HeightAt(generated, 65, 0, 64), 6);
    }

    private static OpenWorldKit KitWithEdits()
    {
        var kit = new OpenWorldKit();
        kit.Authority.Worlds.Worlds[OpenWorldKit.World] = new GameWorldData(OpenWorldKit.World, [
            OpenWorldOps.Terrain(Edited, 1, 500, "sand", 0, (4 * 65) + 4),
            OpenWorldOps.Terrain(Edited, 2, 250, "", (4 * 65) + 4),
        ], []);
        return kit;
    }

    private static int HeightMm(TerrainData terrain, int index) =>
        terrain.BaseMm + (BinaryPrimitives.ReadUInt16LittleEndian(terrain.Heights.AsSpan(index * 2, 2)) * terrain.StepMm);
}
