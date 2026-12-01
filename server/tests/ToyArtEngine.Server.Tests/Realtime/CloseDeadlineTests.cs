using System.Diagnostics;
using System.Net.WebSockets;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// M09 contract §9.2, review finding: a peer that stops reading blocks the send loop; a queued close
/// must still end the connection within <see cref="RealtimeConnection.CloseDeadline"/>, or the
/// connection would hold its slot and its Player forever.
/// </summary>
public sealed class CloseDeadlineTests
{
    [Fact]
    public async Task AConnectionWhosePeerNeverReadsUnregistersAfterAQueuedClose()
    {
        await using var app = await EngineApp.StartAsync();
        var hub = app.Service<RealtimeHub>();
        using var socket = new StalledWebSocket();
        var connection = new RealtimeConnection(socket, RealtimeEncoding.MessagePack, hub, CancellationToken.None);
        var player = new Player(1, "account-stalled", "Tester");
        Assert.True(player.TryAttach(connection, out _));
        connection.Welcomed(player);
        var run = connection.RunAsync(null);
        connection.Send(new Pong { ClientTimeMs = 1, ServerTimeMs = 2 });
        await socket.SendStarted.Task.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        Assert.Equal(1, hub.Count);

        var clock = Stopwatch.StartNew();
        connection.Disconnect(DisconnectReason.SlowConsumer, ServerErrors.SlowConsumer(TimeSpan.FromSeconds(5)));
        await run.WaitAsync(TimeSpan.FromSeconds(15), TestContext.Current.CancellationToken);

        Assert.True(clock.Elapsed < RealtimeConnection.CloseDeadline + TimeSpan.FromSeconds(5), $"closed after {clock.Elapsed}");
        Assert.Equal(0, hub.Count);
        Assert.Null(player.Client); // Detached: the grace window runs and the seat can be released.
        Assert.False(player.IsExpired);
    }

    /// <summary>A socket whose peer never reads: sends and receives block until cancelled, as ManagedWebSocket's do.</summary>
    private sealed class StalledWebSocket : WebSocket
    {
        public TaskCompletionSource SendStarted { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override WebSocketCloseStatus? CloseStatus => null;

        public override string? CloseStatusDescription => null;

        public override WebSocketState State => WebSocketState.Open;

        public override string? SubProtocol => "toyart-msgpack";

        public override void Abort()
        {
        }

        public override Task CloseAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) =>
            Task.Delay(Timeout.Infinite, cancellationToken);

        public override Task CloseOutputAsync(WebSocketCloseStatus closeStatus, string? statusDescription, CancellationToken cancellationToken) =>
            Task.Delay(Timeout.Infinite, cancellationToken);

        public override void Dispose()
        {
        }

        public override async Task<WebSocketReceiveResult> ReceiveAsync(ArraySegment<byte> buffer, CancellationToken cancellationToken)
        {
            await Task.Delay(Timeout.Infinite, cancellationToken).ConfigureAwait(false);
            throw new UnreachableException();
        }

        public override Task SendAsync(ArraySegment<byte> buffer, WebSocketMessageType messageType, bool endOfMessage, CancellationToken cancellationToken)
        {
            SendStarted.TrySetResult();
            return Task.Delay(Timeout.Infinite, cancellationToken);
        }
    }
}
