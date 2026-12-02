using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using Xunit;
using static ToyArtEngine.Server.Tests.RoomCritical.CriticalRoomKit;

namespace ToyArtEngine.Server.Tests.RoomCritical;

/// <summary>
/// M12 contract §10.4: live previews regenerate <c>LiveDebounce</c> after the last change, fold
/// the requests of quick changes into one regeneration, push the new revision to every member and
/// answer every requester; a preview ends with an absent setting, a saved document or a Level
/// change.
/// </summary>
public sealed class RoomCriticalPreviewTests
{
    [Fact]
    public async Task FiveQuickChangesFoldIntoOneRegeneration()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Produce = request => [Placements(Object(0, "tree", (int)request.WorldSeed, 0, 0))];
        var (editor, editorClient, room, _) = kit.Authority.Join();
        var (_, otherClient, _, _) = kit.Authority.Join();
        for (uint i = 1; i <= 5; i++)
        {
            Preview(editor, editorClient, Params(i, 100 + i));
            kit.Authority.Tick(room); // 50 ms apart: each change restarts the 300 ms debounce.
        }

        Assert.Equal(0, room.CriticalRegenerations);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => editorClient.Messages.OfType<CriticalParamsResult>().Count() == 5);

        Assert.Equal(1, room.CriticalRegenerations);
        Assert.Equal(2, kit.Provider.Requests.Count); // The Level load, then one regeneration.
        var request = kit.Provider.Requests.Last();
        Assert.Equal((105u, "3"), (request.WorldSeed, request.Overrides["terrain.amplitude"])); // The last change wins.
        Assert.Equal([1u, 2u, 3u, 4u, 5u], editorClient.Messages.OfType<CriticalParamsResult>().Select(result => result.RequestId));
        Assert.All(editorClient.Messages.OfType<CriticalParamsResult>(), result => Assert.Equal((true, 2u), (result.Ok, result.Revision)));
        Assert.Equal([1u, 2u], otherClient.Messages.OfType<CriticalData>().Select(data => data.Revision)); // Every member gets the new revision.
        Assert.True(room.CriticalPreviewActive);
    }

    [Fact]
    public async Task ANewerChangeCancelsARunningRegenerationAndAnswersBothRequesters()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Placements(Object(0, "tree", 0, 0, 0))];
        var (editor, client, room, _) = kit.Authority.Join();
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        kit.Provider.Gate = gate;

        Preview(editor, client, Params(1, 7));
        kit.Authority.Tick(room);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => kit.Provider.Requests.Count == 2); // The first regeneration runs (held).
        Preview(editor, client, Params(2, 8));
        kit.Authority.Tick(room);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => kit.Provider.Requests.Count == 3);
        gate.SetResult();
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<CriticalParamsResult>().Count() == 2);

        Assert.Equal(2, room.CriticalRegenerations);
        Assert.All(client.Messages.OfType<CriticalParamsResult>(), result => Assert.Equal((true, 2u), (result.Ok, result.Revision)));
        Assert.Equal(2u, room.CriticalRevision); // The cancelled one never applied.
    }

    [Fact]
    public async Task AFailedRegenerationKeepsThePreviousDataAndAnswersWithItsCode()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Placements(Object(0, "tree", 0, 0, 0))];
        var (editor, client, room, _) = kit.Authority.Join();
        kit.Provider.Fail = new CriticalGenerationException("TAE8946", "terrain threw");

        Preview(editor, client, Params(4, 9));
        kit.Authority.Tick(room);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<CriticalParamsResult>().Any());

        var result = client.Single<CriticalParamsResult>();
        Assert.Equal((false, "TAE8946", 1u), (result.Ok, result.Code, result.Revision));
        Assert.Equal(1u, room.CriticalRevision);
        Assert.Single(client.Messages.OfType<CriticalData>());
    }

    [Fact]
    public async Task AnAbsentSettingEndsThePreviewAndRegeneratesTheDocumentsSetting()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Placements(Object(0, "tree", 0, 0, 0))];
        var (editor, client, room, _) = kit.Authority.Join();
        Preview(editor, client, Params(1, 77));
        kit.Authority.Tick(room);
        Preview(editor, client, Params(2, seed: null));
        kit.Authority.Tick(room);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => client.Messages.OfType<CriticalParamsResult>().Count() == 2);

        Assert.False(room.CriticalPreviewActive);
        Assert.Equal((42u, "2"), (kit.Provider.Requests.Last().WorldSeed, kit.Provider.Requests.Last().Overrides["terrain.amplitude"]));
        Assert.Equal(2u, room.CriticalRevision);
    }

    [Fact]
    public async Task APreviewEndsSilentlyWhenTheLevelDocumentsRevisionChanges()
    {
        await using var kit = new CriticalRoomKit();
        var (editor, client, room, _) = kit.Authority.Join();
        Preview(editor, client, Params(1, 77));
        kit.Authority.Tick(room);
        Assert.True(room.CriticalPreviewActive);

        kit.Authority.Wait(Room.CriticalDocumentCheckIntervalMs);
        await kit.Authority.TickUntilAsync(room, () => room.CriticalDocumentChecks == 1);
        Assert.True(room.CriticalPreviewActive); // Same revision: the preview stays.

        kit.Authority.Levels.Levels[AuthorityKit.Yard] = Level(revision: "r2"); // The editor saved the Level.
        kit.Authority.Wait(Room.CriticalDocumentCheckIntervalMs);
        await kit.Authority.TickUntilAsync(room, () => !room.CriticalPreviewActive);

        Assert.DoesNotContain(client.Messages, message => message is CriticalUnavailable);
        Assert.Contains(kit.Authority.Kit.Logs.Lines, line => line.Message.Contains("live preview of Level level.yard ended", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ASaveBeforeThePreviewStartedNeitherEndsItNorLosesTheLatestChange()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Produce = request => [Placements(Object(0, "tree", (int)request.WorldSeed, 0, 0))];
        var (editor, client, room, _) = kit.Authority.Join();
        kit.Authority.Levels.Levels[AuthorityKit.Yard] = Level(revision: "r2"); // Saved with no preview running.

        Preview(editor, client, Params(1, 77));
        kit.Authority.Tick(room);
        await kit.Authority.TickUntilAsync(room, () => room.CriticalDocumentChecks >= 1);
        kit.Authority.Wait(250);
        Preview(editor, client, Params(2, 88)); // The slider keeps moving.
        kit.Authority.Tick(room);
        kit.Authority.Wait(Room.CriticalDocumentCheckIntervalMs);
        await kit.Authority.TickUntilAsync(room, () => room.CriticalDocumentChecks >= 3 && client.Messages.OfType<CriticalParamsResult>().Count() == 2);

        Assert.True(room.CriticalPreviewActive);
        Assert.Equal(88u, kit.Provider.Requests.Last().WorldSeed); // The latest slider value, not the saved setting.
        Assert.DoesNotContain(kit.Authority.Kit.Logs.Lines, line => line.Message.Contains("live preview of Level level.yard ended", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ThePreviewOfAnotherLevelOrABrokenSettingIsRefusedByTheRoom()
    {
        await using var kit = new CriticalRoomKit();
        var (editor, client, room, _) = kit.Authority.Join();
        Preview(editor, client, Params(1, 5, level: "level.other"));
        Preview(editor, client, Params(2, 5, amplitude: "[1, 2]"));
        kit.Authority.Tick(room);

        var results = client.Messages.OfType<CriticalParamsResult>().ToList();
        Assert.Equal([(1u, false, "TAE8949"), (2u, false, "TAE8944")], results.Select(result => (result.RequestId, result.Ok, result.Code)));
        Assert.False(room.CriticalPreviewActive);
    }

    [Fact]
    public async Task ALeavingRequesterIsNotAnswered()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Placements(Object(0, "tree", 0, 0, 0))];
        var (editor, client, room, _) = kit.Authority.Join();
        kit.Authority.Join();
        Preview(editor, client, Params(1, 5));
        kit.Authority.Tick(room);
        RoomManager.PostToRoom(editor, new LeaveCommand(editor, 9, Silent: true));
        kit.Authority.Tick(room);
        kit.Authority.Wait(300);
        await kit.Authority.TickUntilAsync(room, () => room.CriticalRevision == 2);

        Assert.Empty(client.Messages.OfType<CriticalParamsResult>());
    }
}
