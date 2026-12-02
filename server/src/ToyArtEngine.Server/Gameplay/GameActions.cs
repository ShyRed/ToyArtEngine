using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using ToyArtEngine.Server.Generation.Critical;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>
/// A Rule Handler of one Game Action (M10 contract §8.2, ADR 0073): runs on the Room thread with a
/// Room synchronization context and answers with a result or a coded, localizable <see cref="GameError"/>.
/// </summary>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResult">The result type.</typeparam>
public interface IGameActionHandler<TRequest, TResult>
{
    /// <summary>Handles one request.</summary>
    /// <param name="context">The Room, the calling Player, the Tick and the abort token.</param>
    /// <param name="request">The decoded, limit-checked request.</param>
    /// <returns>The outcome: a result or an error.</returns>
    ValueTask<GameActionOutcome<TResult>> HandleAsync(GameActionContext context, TRequest request);
}

/// <summary>The outcome of a Game Action: a result or an error.</summary>
/// <typeparam name="TResult">The result type.</typeparam>
public readonly struct GameActionOutcome<TResult> : IEquatable<GameActionOutcome<TResult>>
{
    private GameActionOutcome(bool ok, TResult? result, GameError? error)
    {
        Ok = ok;
        Result = result;
        Error = error;
    }

    /// <summary>True for a result, false for an error.</summary>
    public bool Ok { get; }

    /// <summary>The result when <see cref="Ok"/>.</summary>
    public TResult? Result { get; }

    /// <summary>The error when not <see cref="Ok"/>.</summary>
    public GameError? Error { get; }

    /// <summary>A successful outcome.</summary>
    /// <param name="result">The result.</param>
    /// <returns>The outcome.</returns>
    [SuppressMessage("Design", "CA1000:Do not declare static members on generic types", Justification = "The M10 contract names these factories; the implicit conversions cover most uses.")]
    public static GameActionOutcome<TResult> Success(TResult result) => new(true, result, null);

    /// <summary>A failed outcome.</summary>
    /// <param name="error">The error.</param>
    /// <returns>The outcome.</returns>
    [SuppressMessage("Design", "CA1000:Do not declare static members on generic types", Justification = "The M10 contract names these factories; the implicit conversions cover most uses.")]
    public static GameActionOutcome<TResult> Failure(GameError error)
    {
        ArgumentNullException.ThrowIfNull(error);
        return new(false, default, error);
    }

    /// <summary>A result is a successful outcome.</summary>
    /// <param name="result">The result.</param>
    public static implicit operator GameActionOutcome<TResult>(TResult result) => Success(result);

    /// <summary>An error is a failed outcome.</summary>
    /// <param name="error">The error.</param>
    public static implicit operator GameActionOutcome<TResult>(GameError error) => Failure(error);

    /// <summary>Equal when both are successes with equal results or failures with equal errors.</summary>
    /// <param name="left">One outcome.</param>
    /// <param name="right">The other.</param>
    /// <returns>Whether they are equal.</returns>
    public static bool operator ==(GameActionOutcome<TResult> left, GameActionOutcome<TResult> right) => left.Equals(right);

    /// <summary>Not equal.</summary>
    /// <param name="left">One outcome.</param>
    /// <param name="right">The other.</param>
    /// <returns>Whether they differ.</returns>
    public static bool operator !=(GameActionOutcome<TResult> left, GameActionOutcome<TResult> right) => !left.Equals(right);

    /// <inheritdoc/>
    public bool Equals(GameActionOutcome<TResult> other) =>
        Ok == other.Ok && EqualityComparer<TResult?>.Default.Equals(Result, other.Result) && Equals(Error, other.Error);

    /// <inheritdoc/>
    public override bool Equals(object? obj) => obj is GameActionOutcome<TResult> other && Equals(other);

    /// <inheritdoc/>
    public override int GetHashCode() => HashCode.Combine(Ok, Result, Error);
}

/// <summary>A Game error: a stable code, a String Table key and named parameters for the text.</summary>
/// <param name="Code">At most 16 characters, e.g. "TOY1001" or an engine "TAE89xx".</param>
/// <param name="Key">At most 128 characters, e.g. "game.errors.notInReach".</param>
/// <param name="Params">Named parameters (at most 16; names ≤ 32, values ≤ 256 characters).</param>
public sealed record GameError(string Code, string Key, IReadOnlyDictionary<string, string>? Params = null)
{
    /// <summary>The error a declared <see cref="GameErrorDef"/> describes, with parameters.</summary>
    /// <param name="def">The declared error (<c>GameProtocol.CollectMarbleErrors.NotInReach</c>).</param>
    /// <param name="parameters">Named parameters.</param>
    /// <returns>The error.</returns>
    public static GameError From(GameErrorDef def, params (string Name, string Value)[] parameters)
    {
        ArgumentNullException.ThrowIfNull(def);
        ArgumentNullException.ThrowIfNull(parameters);
        if (parameters.Length == 0)
        {
            return new GameError(def.Code, def.Key);
        }

        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (name, value) in parameters)
        {
            values[name] = value;
        }

        return new GameError(def.Code, def.Key, values);
    }

    /// <summary>The error with an integer parameter added (formatted invariantly).</summary>
    /// <param name="name">The parameter name.</param>
    /// <param name="value">The value.</param>
    /// <returns>A new error.</returns>
    public GameError With(string name, long value) => With(name, value.ToString(CultureInfo.InvariantCulture));

    /// <summary>The error with a parameter added or replaced.</summary>
    /// <param name="name">The parameter name.</param>
    /// <param name="value">The value.</param>
    /// <returns>A new error.</returns>
    public GameError With(string name, string value)
    {
        var values = Params is null ? new Dictionary<string, string>(StringComparer.Ordinal) : new Dictionary<string, string>(Params, StringComparer.Ordinal);
        values[name] = value;
        return this with { Params = values };
    }
}

/// <summary>What a Rule Handler knows about its call.</summary>
public sealed class GameActionContext
{
    /// <summary>Creates a context (the engine does this for each call).</summary>
    /// <param name="room">The Room.</param>
    /// <param name="player">The calling Player.</param>
    /// <param name="serverTick">The Tick the action started in.</param>
    /// <param name="serverTimeMs">The server's Unix ms at the start.</param>
    /// <param name="aborted">Cancelled at the timeout or when the Room closes.</param>
    public GameActionContext(IGameRoom room, IRoomPlayer player, uint serverTick, long serverTimeMs, CancellationToken aborted)
        : this(room, player, serverTick, serverTimeMs, EmptyCriticalWorld.Instance, aborted)
    {
    }

    /// <summary>Creates a context with the Room's Critical Data (the engine does this for each call).</summary>
    /// <param name="room">The Room.</param>
    /// <param name="player">The calling Player.</param>
    /// <param name="serverTick">The Tick the action started in.</param>
    /// <param name="serverTimeMs">The server's Unix ms at the start.</param>
    /// <param name="critical">The Room's current Critical Data.</param>
    /// <param name="aborted">Cancelled at the timeout or when the Room closes.</param>
    public GameActionContext(IGameRoom room, IRoomPlayer player, uint serverTick, long serverTimeMs, ICriticalWorld critical, CancellationToken aborted)
    {
        ArgumentNullException.ThrowIfNull(room);
        ArgumentNullException.ThrowIfNull(player);
        ArgumentNullException.ThrowIfNull(critical);
        Room = room;
        Player = player;
        ServerTick = serverTick;
        ServerTimeMs = serverTimeMs;
        Aborted = aborted;
        Critical = critical;
    }

    /// <summary>The Room the action runs in.</summary>
    public IGameRoom Room { get; }

    /// <summary>The calling Player.</summary>
    public IRoomPlayer Player { get; }

    /// <summary>The server Tick when the action started.</summary>
    public uint ServerTick { get; }

    /// <summary>The server's Unix ms when the action started.</summary>
    public long ServerTimeMs { get; }

    /// <summary>Cancelled at <c>GameActionTimeout</c> or when the Room closes.</summary>
    public CancellationToken Aborted { get; }

    /// <summary>
    /// The Room's current Critical Data (M12 §10.5): terrain heights, layout cells and Gameplay
    /// Objects. Read on the Room thread only; never blocks. Revision 0 without Critical Data.
    /// </summary>
    public ICriticalWorld Critical { get; }
}

/// <summary>The engine's checks before a Rule Handler runs (SEC-08), per action.</summary>
public sealed class GameActionOptions
{
    /// <summary>Minimum time between two calls of one Player. Default none.</summary>
    public TimeSpan Cooldown { get; set; } = TimeSpan.Zero;

    /// <summary>Calls per second of one Player (token bucket). Default 10.</summary>
    public int MaxPerSecond { get; set; } = 10;

    /// <summary>Refuse calls while the Player Character is unplaced (TAE8921). Default true.</summary>
    public bool RequirePlacedCharacter { get; set; } = true;
}
