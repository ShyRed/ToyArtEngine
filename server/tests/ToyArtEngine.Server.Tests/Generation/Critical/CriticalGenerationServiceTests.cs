using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §7.3, §18.2: workers, priorities, in-flight sharing, timeouts, failures and shutdown.</summary>
public sealed class CriticalGenerationServiceTests
{
    private const string RecipeName = "yard.sample";

    [Fact]
    public async Task StepsGetTheirSeedsParamsAndEarlierOutputs()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        var ground = new FakeGenerator("ground");
        var props = new FakeGenerator("props");
        var content = Content(CriticalTestKit.Step("ground", "ground", parameters: """{ "size": 9 }"""), CriticalTestKit.Step("props", "props"));
        await using var service = CriticalTestKit.Service(database, content, [ground, props]);

        var result = await service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 42, overrides: new Dictionary<string, string> { ["props.mode"] = "\"hilly\"" }), cancellation);

        var chunkSeed = SeedHierarchy.ChunkSeed(42, 0, 0);
        Assert.Equal(["ground", "props"], result.Outputs.Select(output => output.StepId));
        Assert.Equal(SeedHierarchy.StepSeed(chunkSeed, "ground"), result.Outputs[0].Seed);
        Assert.Equal(SeedHierarchy.StepSeed(chunkSeed, "props"), props.LastContext!.Seed);
        Assert.Equal(42u, props.LastContext.WorldSeed);
        Assert.Equal(9, ground.LastContext!.Params.Integer("size"));
        Assert.Equal("hilly", props.LastContext.Params.String("mode"));
        Assert.Empty(ground.LastContext.Earlier);
        Assert.Equal(result.Outputs[0].Payload.Hash, props.LastContext.Earlier["ground"].Hash);
        Assert.StartsWith("ground=", result.Outputs[1].Payload.As<FakeData>().Text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task EqualRequestsInFlightShareOneRun()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        using var gate = new ManualResetEventSlim();
        var ground = new FakeGenerator("ground") { Body = context => Wait(gate, context) };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground]);

        var first = service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
        var second = service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
        await WaitUntil(() => ground.Calls == 1);
        gate.Set();
        var results = await Task.WhenAll(first, second);

        Assert.Equal(1, ground.Calls);
        Assert.Same(results[0], results[1]);
    }

    [Fact]
    public async Task ACallersCancellationOnlyDetachesThatCaller()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        using var gate = new ManualResetEventSlim();
        var ground = new FakeGenerator("ground") { Body = context => Wait(gate, context) };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground]);
        using var leaving = new CancellationTokenSource();

        var detached = service.GetAsync(CriticalTestKit.Request(RecipeName), leaving.Token);
        var staying = service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
        await WaitUntil(() => ground.Calls == 1);
        await leaving.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => detached);
        Assert.False(ground.LastContext!.Cancellation.IsCancellationRequested);
        gate.Set();
        Assert.Single((await staying).Outputs);
    }

    [Fact]
    public async Task WhenEveryCallerLeavesTheRunIsCancelled()
    {
        using var database = CriticalTestKit.Database();
        var ground = new FakeGenerator("ground") { Body = context => Wait(null, context) };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground]);
        using var leaving = new CancellationTokenSource();

        var request = service.GetAsync(CriticalTestKit.Request(RecipeName), leaving.Token);
        await WaitUntil(() => ground.Calls == 1);
        await leaving.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => request);
        await WaitUntil(() => ground.LastContext!.Cancellation.IsCancellationRequested);
    }

    [Fact]
    public async Task WorkersTakeNowBeforeAhead()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        using var gate = new ManualResetEventSlim();
        var order = new List<uint>();
        var ground = new FakeGenerator("ground")
        {
            Body = context =>
            {
                lock (order)
                {
                    order.Add(context.WorldSeed);
                }

                return context.WorldSeed == 1 ? Wait(gate, context) : FakeGenerator.DefaultOutput(context);
            },
        };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground], CriticalTestKit.Options(workers: 1));

        var blocker = service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 1), cancellation);
        await WaitUntil(() => ground.Calls == 1);
        var ahead = service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 2, priority: CriticalPriority.Ahead), cancellation);
        var now = service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 3), cancellation);
        await WaitUntil(() => service.QueueLength == 2);
        gate.Set();
        await Task.WhenAll(blocker, ahead, now);

        Assert.Equal([1u, 3u, 2u], order);
    }

    [Fact]
    public async Task AStepOverItsTimeoutIsTae8947()
    {
        using var database = CriticalTestKit.Database();
        var ground = new FakeGenerator("ground") { Body = context => Wait(null, context) };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground], CriticalTestKit.Options(timeoutMs: 150));

        var error = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), TestContext.Current.CancellationToken));

        Assert.Equal(ToyArtErrorCodes.CriticalGenerationTimeout, error.Code);
        await WaitUntil(() => ground.LastContext!.Cancellation.IsCancellationRequested);
    }

    [Fact]
    public async Task APayloadReturnedWhenTheTimeoutCancelsTheStepIsStillTae8947()
    {
        // The Generator returns the moment its token is cancelled, racing WaitAsync's own
        // cancellation; repeated so the race lands on the late return many times.
        for (var attempt = 0; attempt < 20; attempt++)
        {
            using var database = CriticalTestKit.Database();
            var ground = new FakeGenerator("ground")
            {
                Body = context =>
                {
                    while (!context.Cancellation.IsCancellationRequested)
                    {
                        Thread.SpinWait(64);
                    }

                    return FakeGenerator.DefaultOutput(context);
                },
            };
            await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground], CriticalTestKit.Options(timeoutMs: 20));

            var error = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), TestContext.Current.CancellationToken));

            Assert.Equal(ToyArtErrorCodes.CriticalGenerationTimeout, error.Code);
        }
    }

    [Fact]
    public async Task AGeneratorThatIgnoresItsTokenStillTimesOut()
    {
        using var database = CriticalTestKit.Database();
        using var gate = new ManualResetEventSlim();
        var ground = new FakeGenerator("ground")
        {
            Body = context =>
            {
                gate.Wait(TimeSpan.FromSeconds(10), CancellationToken.None);
                return FakeGenerator.DefaultOutput(context);
            },
        };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground], CriticalTestKit.Options(timeoutMs: 150));

        var error = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), TestContext.Current.CancellationToken));
        gate.Set();

        Assert.Equal(ToyArtErrorCodes.CriticalGenerationTimeout, error.Code);
    }

    [Fact]
    public async Task AGeneratorWithTooManyStuckRunsIsRefusedUntilTheyEnd()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        using var gate = new ManualResetEventSlim();
        var ground = new FakeGenerator("ground")
        {
            Body = context =>
            {
                gate.Wait(TimeSpan.FromSeconds(20), CancellationToken.None); // Ignores its token.
                return FakeGenerator.DefaultOutput(context);
            },
        };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground], CriticalTestKit.Options(timeoutMs: 150));

        for (var run = 0; run < CriticalChunkRunner.MaxAbandonedRuns; run++)
        {
            var timedOut = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation));
            Assert.Equal(ToyArtErrorCodes.CriticalGenerationTimeout, timedOut.Code);
        }

        var refused = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation));

        Assert.Equal(ToyArtErrorCodes.CriticalGenerationTimeout, refused.Code);
        Assert.Contains("timed out and are still running", refused.Message, StringComparison.Ordinal);
        Assert.Equal(CriticalChunkRunner.MaxAbandonedRuns, ground.Calls); // No third thread was taken.

        gate.Set(); // The stuck runs end, so the Generator runs again.
        var deadline = DateTime.UtcNow.AddSeconds(5);
        CriticalChunkResult? result = null;
        while (result is null)
        {
            try
            {
                result = await service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation);
            }
            catch (CriticalGenerationException) when (DateTime.UtcNow < deadline)
            {
                await Task.Delay(10, cancellation);
            }
        }

        Assert.Equal(CriticalChunkRunner.MaxAbandonedRuns + 1, ground.Calls);
    }

    [Fact]
    public async Task AThrowingGeneratorFailsTheWholeRequestWithTae8946()
    {
        using var database = CriticalTestKit.Database();
        var props = new FakeGenerator("props") { Body = _ => throw new InvalidOperationException("boom") };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground"), CriticalTestKit.Step("props", "props")), [new FakeGenerator("ground"), props]);

        var error = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), TestContext.Current.CancellationToken));

        Assert.Equal(ToyArtErrorCodes.CriticalGeneratorFailed, error.Code);
        Assert.Contains("boom", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AGeneratorsOwnCodeIsKept()
    {
        using var database = CriticalTestKit.Database();
        var ground = new FakeGenerator("ground") { Body = _ => throw new CriticalGenerationException("GAME0001", "bad input") };
        await using var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground]);

        var error = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), TestContext.Current.CancellationToken));

        Assert.Equal("GAME0001", error.Code);
    }

    [Fact]
    public async Task OversizedWrongTagAndInvalidPayloadsAreTae8945()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        var big = new FakeGenerator("big") { Body = _ => CriticalPayload.From(new FakeData { Text = new string('x', 300) }) };
        var wrongTag = new FakeGenerator("wrong") { Body = _ => CriticalPayload.From(new ToyArtEngine.Protocol.PlacementData()) };
        var content = new MemoryContent();
        content.Set("recipe.a-big", CriticalTestKit.Recipe("a.big", CriticalTestKit.Step("s", "big")));
        content.Set("recipe.a-wrong", CriticalTestKit.Recipe("a.wrong", CriticalTestKit.Step("s", "wrong")));
        content.Set("recipe.a-checked", CriticalTestKit.Recipe("a.checked", CriticalTestKit.Step("s", "checked")));
        await using var service = CriticalTestKit.Service(
            database, content, [big, wrongTag, new FakeGenerator("checked")], CriticalTestKit.Options(maxPayloadBytes: 256), [new RefuseAll()]);

        var tooLarge = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request("a.big"), cancellation));
        var tag = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request("a.wrong"), cancellation));
        var refused = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request("a.checked"), cancellation));

        Assert.Equal([ToyArtErrorCodes.InvalidCriticalData, ToyArtErrorCodes.InvalidCriticalData, ToyArtErrorCodes.InvalidCriticalData], new[] { tooLarge.Code, tag.Code, refused.Code });
        Assert.Contains("MaxPayloadBytes (256)", tooLarge.Message, StringComparison.Ordinal);
        Assert.Contains("its tag is 202", tag.Message, StringComparison.Ordinal);
        Assert.Contains("no proxies allowed", refused.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UnknownGeneratorsVersionMismatchesAndBadParamsAreOneTae8944()
    {
        using var database = CriticalTestKit.Database();
        var content = Content(
            CriticalTestKit.Step("a", "grond"),
            CriticalTestKit.Step("b", "ground", version: 3),
            CriticalTestKit.Step("c", "ground", parameters: """{ "size": 0 }"""));
        await using var service = CriticalTestKit.Service(database, content, [new FakeGenerator("ground")]);

        var error = await Assert.ThrowsAsync<CriticalGenerationException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), TestContext.Current.CancellationToken));

        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, error.Code);
        Assert.Contains("no Critical Generator \"grond\" is registered (did you mean \"ground\"?)", error.Message, StringComparison.Ordinal);
        Assert.Contains("written for ground version 3; the server has 1", error.Message, StringComparison.Ordinal);
        Assert.Contains("below the minimum 1", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task StoppingCancelsQueuedRequestsAndRefusesNewOnes()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var database = CriticalTestKit.Database();
        var ground = new FakeGenerator("ground") { Body = context => Wait(null, context) };
        var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground], CriticalTestKit.Options(workers: 1));

        var running = service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 1), cancellation);
        await WaitUntil(() => ground.Calls == 1);
        var queued = service.GetAsync(CriticalTestKit.Request(RecipeName, worldSeed: 2), cancellation);
        await service.StopAsync(cancellation);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => running);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => queued);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetAsync(CriticalTestKit.Request(RecipeName), cancellation));
        await service.DisposeAsync();
    }

    [Fact]
    public async Task DisposingWhileTheHostStopsWaitsForTheWorkers()
    {
        // The host's StopAsync and the container's DisposeAsync can overlap: the second stop
        // returns at once, so disposing must still wait for the workers before it frees the
        // stopping token and the queue semaphore they read (CI saw ObjectDisposedException).
        using var database = CriticalTestKit.Database();
        var ground = new FakeGenerator("ground");
        for (var round = 0; round < 50; round++)
        {
            var service = CriticalTestKit.Service(database, Content(CriticalTestKit.Step("ground", "ground")), [ground], CriticalTestKit.Options(workers: 4));
            await service.StartAsync(TestContext.Current.CancellationToken);

            var hostStop = service.StopAsync(CancellationToken.None);
            await service.DisposeAsync();
            await hostStop;
        }
    }

    [Fact]
    public void TheSharingKeyIgnoresOverrideOrderButNotValues()
    {
        var a = CriticalTestKit.Request(RecipeName, overrides: new Dictionary<string, string> { ["x.a"] = "1", ["x.b"] = "2" });
        var b = CriticalTestKit.Request(RecipeName, overrides: new Dictionary<string, string> { ["x.b"] = "2", ["x.a"] = "1" });
        var c = CriticalTestKit.Request(RecipeName, overrides: new Dictionary<string, string> { ["x.b"] = "3", ["x.a"] = "1" });

        Assert.Equal(Flight.KeyOf(a), Flight.KeyOf(b));
        Assert.NotEqual(Flight.KeyOf(a), Flight.KeyOf(c));
    }

    private static MemoryContent Content(params string[] steps)
    {
        var content = new MemoryContent();
        content.Set("recipe.yard-sample", CriticalTestKit.Recipe(RecipeName, steps));
        return content;
    }

    /// <summary>Blocks until the gate opens (or forever with null), honouring the step token.</summary>
    private static CriticalPayload Wait(ManualResetEventSlim? gate, CriticalGenerationContext context)
    {
        if (gate is null)
        {
            context.Cancellation.WaitHandle.WaitOne(TimeSpan.FromSeconds(10));
        }
        else
        {
            gate.Wait(TimeSpan.FromSeconds(10), context.Cancellation);
        }

        return FakeGenerator.DefaultOutput(context);
    }

    private static async Task WaitUntil(Func<bool> condition)
    {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (!condition())
        {
            Assert.True(DateTime.UtcNow < deadline, "timed out waiting for the condition");
            await Task.Delay(10, TestContext.Current.CancellationToken);
        }
    }

    private sealed class RefuseAll : ICriticalOutputValidator
    {
        public IReadOnlyList<string> Validate(CriticalGenerationContext context, CriticalPayload payload) => ["no proxies allowed"];
    }
}
