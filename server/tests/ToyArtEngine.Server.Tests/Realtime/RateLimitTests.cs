using System.Diagnostics.Metrics;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>M09 contract §9.2: the per-connection token bucket drops excess messages and disconnects after 2 s over the limit (TAE8913).</summary>
public sealed class RateLimitTests
{
    [Fact]
    public void TheBucketAllowsABurstOfTwiceTheRateThenTheRate()
    {
        var limiter = new MessageRateLimiter(10, 0);

        var burst = Enumerable.Range(0, 25).Count(_ => limiter.TryTake(0));
        var afterOneSecond = Enumerable.Range(0, 25).Count(_ => limiter.TryTake(1000));

        Assert.Equal(20, burst);
        Assert.Equal(10, afterOneSecond);
    }

    [Fact]
    public void OnlyTwoSecondsStraightOverTheLimitDisconnect()
    {
        var limiter = new MessageRateLimiter(10, 0);
        for (var index = 0; index < 20; index++)
        {
            limiter.TryTake(0);
        }

        Assert.False(limiter.TryTake(0));
        Assert.False(limiter.ShouldDisconnect(1999));

        // Sustained 50 messages per second: the bucket never refills to half, so the run continues.
        var now = 0L;
        while (now < 2000)
        {
            now += 20;
            limiter.TryTake(now);
        }

        Assert.True(limiter.ShouldDisconnect(now));
    }

    [Fact]
    public void ABucketRefilledToHalfEndsTheRunOverTheLimit()
    {
        var limiter = new MessageRateLimiter(10, 0);
        for (var index = 0; index < 21; index++)
        {
            limiter.TryTake(0);
        }

        Assert.True(limiter.TryTake(1100)); // 11 tokens refilled: at least half the burst after this message.
        Assert.False(limiter.ShouldDisconnect(5000));
    }

    [Fact]
    public async Task AConnectionThatKeepsSendingTooFastIsDisconnected()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:MaxMessagesPerSecond"] = "5" });
        using var metrics = new MetricRecorder(app.Service<IMeterFactory>());
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = client;

        var sending = Task.Run(
            async () =>
            {
                for (var index = 0; index < 400 && client.Socket.State == System.Net.WebSockets.WebSocketState.Open; index++)
                {
                    try
                    {
                        await client.SendAsync(new Ping { ClientTimeMs = index });
                        await Task.Delay(10);
                    }
                    catch (Exception exception) when (exception is System.Net.WebSockets.WebSocketException or InvalidOperationException or IOException)
                    {
                        break; // The server closed the connection.
                    }
                }
            },
            TestContext.Current.CancellationToken);
        var disconnect = await client.ExpectAsync<Disconnect>(timeout: TimeSpan.FromSeconds(15));
        await sending;

        Assert.Equal(DisconnectReason.RateLimited, disconnect.Reason);
        Assert.Equal("TAE8913", disconnect.Code);
        Assert.True(metrics.Sum("toyart.realtime.rejected", "reason=rateLimited") > 0);
        Assert.True(client.Received.OfType<Pong>().Count() < 100);
    }
}
