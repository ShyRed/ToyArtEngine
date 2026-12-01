using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>Why a Game Action run ended without a handler outcome.</summary>
internal enum GameActionRunFailure
{
    /// <summary>The handler ran and answered (a result or a Game error).</summary>
    None,

    /// <summary>The request payload failed the codec before the handler ran (TAE8920).</summary>
    PayloadMalformed,
}

/// <summary>What one run of a Game Action produced.</summary>
/// <param name="Failure">Set when the payload never reached the handler.</param>
/// <param name="Outcome">The handler's encoded outcome (null when <paramref name="Failure"/> is set).</param>
/// <param name="Problem">What was wrong with the payload.</param>
internal sealed record GameActionRun(GameActionRunFailure Failure, GameActionRawOutcome? Outcome, string Problem = "")
{
    /// <summary>A payload the codec refused.</summary>
    /// <param name="problem">The codec's message.</param>
    /// <returns>The run.</returns>
    public static GameActionRun Malformed(string problem) => new(GameActionRunFailure.PayloadMalformed, null, problem);
}

/// <summary>
/// One Game Action the Room can dispatch: a Game's registered Rule Handler or an engine built-in
/// (§8.6). Runs on the Room thread; exceptions of the handler propagate (the Room turns them into TAE8923).
/// </summary>
internal abstract class GameActionEntry
{
    /// <summary>The tag.</summary>
    public abstract int Tag { get; }

    /// <summary>The action's name (logs, metrics).</summary>
    public abstract string Name { get; }

    /// <summary>The engine's checks.</summary>
    public abstract GameActionOptions Options { get; }

    /// <summary>Decodes the payload, runs the handler and encodes its outcome.</summary>
    /// <param name="services">The Room's service scope.</param>
    /// <param name="context">The call's context.</param>
    /// <param name="payload">The request payload bytes.</param>
    /// <param name="maxDepth">The decode depth limit.</param>
    /// <returns>The run.</returns>
    public abstract ValueTask<GameActionRun> RunAsync(IServiceProvider services, GameActionContext context, ReadOnlyMemory<byte> payload, int maxDepth);
}

/// <summary>
/// A Game's registered handler. <see cref="GameActionRegistration.RunAsync"/> decodes the payload
/// before it resolves the handler, so a codec failure seen before the handler was resolved is a
/// malformed payload (TAE8920); any later failure belongs to the handler (TAE8923).
/// </summary>
/// <param name="registration">The registration.</param>
internal sealed class RegisteredGameAction(GameActionRegistration registration) : GameActionEntry
{
    /// <inheritdoc/>
    public override int Tag => registration.Tag;

    /// <inheritdoc/>
    public override string Name => registration.Name;

    /// <inheritdoc/>
    public override GameActionOptions Options => registration.Options;

    /// <inheritdoc/>
    public override async ValueTask<GameActionRun> RunAsync(IServiceProvider services, GameActionContext context, ReadOnlyMemory<byte> payload, int maxDepth)
    {
        var tracking = new ResolveTrackingProvider(services);
        try
        {
            var outcome = await registration.RunAsync(tracking, context, payload, maxDepth).ConfigureAwait(true);
            return new GameActionRun(GameActionRunFailure.None, outcome);
        }
        catch (ProtocolMessageException exception) when (!tracking.Resolved)
        {
            return GameActionRun.Malformed(exception.Message);
        }
    }

    /// <summary>Remembers whether anything was resolved (the handler is resolved right after the decode).</summary>
    private sealed class ResolveTrackingProvider(IServiceProvider inner) : IServiceProvider
    {
        public bool Resolved { get; private set; }

        public object? GetService(Type serviceType)
        {
            Resolved = true;
            return inner.GetService(serviceType);
        }
    }
}

/// <summary>An engine built-in action (§8.6): a typed handler function with the engine's descriptor.</summary>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResult">The result type.</typeparam>
/// <param name="action">The engine descriptor (<see cref="EngineActions"/>).</param>
/// <param name="options">The engine's checks for it.</param>
/// <param name="handle">The handler.</param>
internal sealed class BuiltInGameAction<TRequest, TResult>(
    GameActionDescriptor<TRequest, TResult> action, GameActionOptions options, Func<GameActionContext, TRequest, ValueTask<GameActionOutcome<TResult>>> handle) : GameActionEntry
{
    /// <inheritdoc/>
    public override int Tag => action.Tag;

    /// <inheritdoc/>
    public override string Name => action.Name;

    /// <inheritdoc/>
    public override GameActionOptions Options { get; } = options;

    /// <inheritdoc/>
    public override async ValueTask<GameActionRun> RunAsync(IServiceProvider services, GameActionContext context, ReadOnlyMemory<byte> payload, int maxDepth)
    {
        TRequest request;
        try
        {
            request = action.Request.Decode(payload, maxDepth);
        }
        catch (ProtocolMessageException exception)
        {
            return GameActionRun.Malformed(exception.Message);
        }

        var outcome = await handle(context, request).ConfigureAwait(true);
        var raw = outcome.Ok
            ? new GameActionRawOutcome(true, action.Result.Encode(outcome.Result!), null)
            : new GameActionRawOutcome(false, [], outcome.Error);
        return new GameActionRun(GameActionRunFailure.None, raw);
    }
}

/// <summary>The tag → action table of one Room: the engine built-ins plus the Game's registered handlers.</summary>
internal static class GameActionTable
{
    /// <summary>Builds the table; on a duplicate tag the first registration wins (startup validation reports duplicates).</summary>
    /// <param name="registry">The Game's registrations.</param>
    /// <param name="builtIns">The engine built-ins.</param>
    /// <returns>The table.</returns>
    public static Dictionary<int, GameActionEntry> Build(GameplayRegistry registry, IEnumerable<GameActionEntry> builtIns)
    {
        var table = new Dictionary<int, GameActionEntry>();
        foreach (var entry in builtIns)
        {
            table.TryAdd(entry.Tag, entry);
        }

        foreach (var registration in registry.Actions)
        {
            table.TryAdd(registration.Tag, new RegisteredGameAction(registration));
        }

        return table;
    }
}
