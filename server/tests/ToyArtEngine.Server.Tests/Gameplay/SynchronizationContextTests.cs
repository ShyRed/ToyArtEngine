using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M10 contract §8.3 (ADR 0073): Rule Handlers run under a Room synchronization context, so their
/// continuations run on the Room thread in a later Tick; a handler past <c>GameActionTimeout</c>
/// answers TAE8922 and a late completion is ignored; a thrown exception answers TAE8923.
/// </summary>
public sealed class SynchronizationContextTests
{
    private static readonly CollectMarbleResult Collected = new() { ItemId = "marble", Count = 1, Total = 1 };

    [Fact]
    public async Task AContinuationAfterAYieldRunsOnTheRoomThreadInTheNextTick()
    {
        var ticks = new List<uint>();
        SynchronizationContext? during = null;
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, async (context, _) =>
        {
            during = SynchronizationContext.Current;
            ticks.Add(context.Room.ServerTick);
            await Task.Yield();
            ticks.Add(context.Room.ServerTick);
            return Collected;
        }));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        room.Tick(1100);
        Assert.Null(ResultOf(client, 1));
        Assert.Null(SynchronizationContext.Current);

        room.Tick(1150);
        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.IsType<RoomSynchronizationContext>(during);
        Assert.Equal(ticks[0] + 1, ticks[1]);
    }

    [Fact]
    public async Task AContinuationCompletedOnAnotherThreadRunsOnTheTickingThread()
    {
        var external = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var continuationThread = -1;
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, async (context, _) =>
        {
            await external.Task;
            continuationThread = Environment.CurrentManagedThreadId;
            return Collected;
        }));
        var (player, client, room) = kit.Join();
        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        room.Tick(1100);

        await Task.Run(external.SetResult, TestContext.Current.CancellationToken);
        Assert.Equal(-1, continuationThread); // Posted to the inbox, not run on the completing thread.

        room.Tick(1150);
        Assert.Equal(Environment.CurrentManagedThreadId, continuationThread);
        Assert.True(ResultOf(client, 1)!.Ok);
    }

    [Fact]
    public async Task AHandlerThatYieldsInALoopNeverHoldsOneTick()
    {
        var iterations = 0;
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, async (context, _) =>
        {
            while (!context.Aborted.IsCancellationRequested)
            {
                iterations++;
                await Task.Yield();
            }

            return Collected;
        }));
        var (player, client, room) = kit.Join();
        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);

        room.Tick(1100);
        room.Tick(1150);
        room.Tick(1200);

        Assert.Equal(3, iterations);
    }

    [Fact]
    public async Task AHandlerPastTheTimeoutAnswersTae8922AndALateCompletionIsIgnored()
    {
        var release = new TaskCompletionSource();
        CancellationToken aborted = default;
        await using var kit = new GameplayTestKit(
            (kit, services) => kit.Handle(services, GameProtocol.CollectMarble, async (context, _) =>
            {
                aborted = context.Aborted;
                await release.Task;
                return Collected;
            }),
            options => options.Realtime.GameActionTimeout = TimeSpan.FromSeconds(1));
        var (player, client, room) = kit.Join();
        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        room.Tick(2000);

        room.Tick(2999);
        Assert.Null(ResultOf(client, 1));
        Assert.False(aborted.IsCancellationRequested);

        room.Tick(3000);
        Assert.Equal(ToyArtErrorCodes.GameActionTimeout, ErrorOf(client, 1).Code);
        Assert.Equal("engine.errors.gameActionTimeout", ErrorOf(client, 1).Key);
        Assert.True(aborted.IsCancellationRequested);
        Assert.Contains(kit.Rooms.Logs.Lines, entry => entry.Message.Contains(ToyArtErrorCodes.GameActionTimeout, StringComparison.Ordinal));

        release.SetResult();
        room.Tick(3050);
        room.Tick(3100);
        Assert.Single(client.Messages.OfType<ToyArtEngine.Protocol.GameActionResult>());
    }

    [Fact]
    public async Task AThrowingHandlerAnswersTae8923AndIsLoggedWithTheActionName()
    {
        await using var kit = new GameplayTestKit((kit, services) =>
        {
            kit.Handle<CollectMarbleRequest, CollectMarbleResult>(services, GameProtocol.CollectMarble, (_, _) => throw new InvalidOperationException("boom"));
            kit.Handle<StoreBlobRequest, StoreBlobResult>(services, GameProtocol.StoreBlob, async (_, _) =>
            {
                await Task.Yield();
                throw new InvalidOperationException("late boom");
            });
        });
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        Call(player, client, GameProtocol.StoreBlob, new StoreBlobRequest { Seq = 1 }, 2);
        room.Tick(1100);
        room.Tick(1150);

        Assert.Equal(ToyArtErrorCodes.GameActionFailed, ErrorOf(client, 1).Code);
        Assert.Equal("engine.errors.gameActionFailed", ErrorOf(client, 2).Key);
        var failures = kit.Rooms.Logs.Lines.Where(entry => entry.Level == LogLevel.Error && entry.Message.Contains(ToyArtErrorCodes.GameActionFailed, StringComparison.Ordinal)).ToList();
        Assert.Contains(failures, entry => entry.Message.Contains("CollectMarble", StringComparison.Ordinal));
        Assert.Contains(failures, entry => entry.Message.Contains("StoreBlob", StringComparison.Ordinal));
    }

    [Fact]
    public async Task TouchingTheRoomAfterConfigureAwaitFalseFailsWithTae8923InDevelopment()
    {
        var left = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await using var kit = new GameplayTestKit(
            (kit, services) => kit.Handle(services, GameProtocol.CollectMarble, async (context, _) =>
            {
                await Task.Delay(1, TestContext.Current.CancellationToken).ConfigureAwait(false);
                try
                {
                    GC.KeepAlive(context.Room.Players);
                    return Collected;
                }
                finally
                {
                    left.SetResult();
                }
            }),
            development: true);
        var (player, client, room) = kit.Join();
        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        room.Tick(1100);

        await left.Task.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        for (var tick = 0; tick < 50 && ResultOf(client, 1) is null; tick++)
        {
            room.Tick(1150 + tick);
            await Task.Delay(10, TestContext.Current.CancellationToken);
        }

        Assert.Equal(ToyArtErrorCodes.GameActionFailed, ErrorOf(client, 1).Code);
    }

    [Fact]
    public async Task EditLayersOffTheRoomThreadFailWithTae8923InDevelopment()
    {
        await using var kit = new GameplayTestKit(development: true);
        var (_, _, room) = kit.Join();

        var place = Assert.Throws<InvalidOperationException>(() => room.EditLayers.Place("prefab.crate", default));
        Assert.StartsWith(ToyArtErrorCodes.GameActionFailed, place.Message, StringComparison.Ordinal);
        Assert.Throws<InvalidOperationException>(() => room.EditLayers.All);
        Assert.Throws<InvalidOperationException>(() => room.EditLayers.Remove("crate"));
        Assert.Throws<InvalidOperationException>(() => room.EditLayers.Modify("crate", new Dictionary<string, byte[]>()));
    }

    [Fact]
    public async Task TheRoomContextRefusesSendOffTheRoomThread()
    {
        await using var kit = new GameplayTestKit();
        var (_, _, room) = kit.Join();

        Assert.Throws<NotSupportedException>(() => room.SyncContext.Send(_ => { }, null));
        using (room.EnterRoomThread())
        {
            var ran = false;
            room.SyncContext.Send(_ => ran = true, null);
            Assert.True(ran);
            Assert.Same(room.SyncContext, SynchronizationContext.Current);
        }

        Assert.Null(SynchronizationContext.Current);
    }
}
