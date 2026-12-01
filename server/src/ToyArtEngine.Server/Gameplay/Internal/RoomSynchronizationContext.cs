using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The synchronization context Rule Handlers run under (M10 contract §8.3, ADR 0073). A continuation
/// posted from another thread becomes a <see cref="GameContinuationCommand"/> in the Room's inbox,
/// so it runs on the Room thread in the next drain. A continuation posted on the Room thread itself
/// is held until <see cref="FlushDeferred"/> (called after the inbox drain), so it runs in the next
/// Tick: a handler that yields in a loop can never keep one Tick's drain busy forever.
/// </summary>
internal sealed class RoomSynchronizationContext : SynchronizationContext
{
    [ThreadStatic]
    private static RoomSynchronizationContext? _active;

    private readonly Action<RoomCommand> _post;
    private readonly List<GameContinuationCommand> _deferred = [];

    /// <summary>Creates the context of one Room.</summary>
    /// <param name="post">Posts a command into the Room's inbox (thread safe).</param>
    /// <param name="checkThread">True to make <see cref="CheckOnRoomThread"/> throw off the Room thread (Development).</param>
    public RoomSynchronizationContext(Action<RoomCommand> post, bool checkThread)
    {
        _post = post;
        CheckThread = checkThread;
    }

    /// <summary>True when <see cref="CheckOnRoomThread"/> enforces the Room thread (Development).</summary>
    public bool CheckThread { get; }

    /// <summary>True while the calling thread runs Room code under this context.</summary>
    public bool IsOnRoomThread => ReferenceEquals(_active, this);

    /// <inheritdoc/>
    public override void Post(SendOrPostCallback d, object? state)
    {
        ArgumentNullException.ThrowIfNull(d);
        var command = new GameContinuationCommand(d, state);
        if (IsOnRoomThread)
        {
            _deferred.Add(command);
            return;
        }

        _post(command);
    }

    /// <summary>Runs <paramref name="d"/> at once on the Room thread; refused elsewhere (it would block the caller on the Room).</summary>
    /// <param name="d">The callback.</param>
    /// <param name="state">Its state.</param>
    public override void Send(SendOrPostCallback d, object? state)
    {
        ArgumentNullException.ThrowIfNull(d);
        if (!IsOnRoomThread)
        {
            throw new NotSupportedException("A Room synchronization context runs callbacks only on the Room thread; use Post.");
        }

        d(state);
    }

    /// <summary>This context (a Room has one context for its whole life).</summary>
    /// <returns>The same instance.</returns>
    public override SynchronizationContext CreateCopy() => this;

    /// <summary>Moves the continuations the Room thread posted this Tick into the inbox (they run in the next Tick).</summary>
    public void FlushDeferred()
    {
        foreach (var command in _deferred)
        {
            _post(command);
        }

        _deferred.Clear();
    }

    /// <summary>
    /// Marks the calling thread as the Room thread and makes this the current synchronization context
    /// until the returned scope is disposed. Scopes nest (the outer one is restored).
    /// </summary>
    /// <returns>The scope.</returns>
    public Scope Enter() => new(this);

    /// <summary>Throws TAE8923 when Room state is touched off the Room thread (only when <see cref="CheckThread"/>).</summary>
    /// <exception cref="InvalidOperationException">Not on the Room thread.</exception>
    public void CheckOnRoomThread()
    {
        if (CheckThread && !IsOnRoomThread)
        {
            throw new InvalidOperationException(
                $"{ToyArtErrorCodes.GameActionFailed}: Room state was touched off the Room thread; never use ConfigureAwait(false) before touching the Room.");
        }
    }

    /// <summary>The Room thread marker and the current synchronization context, restored on dispose.</summary>
    internal readonly struct Scope : IDisposable
    {
        private readonly RoomSynchronizationContext? _previousActive;
        private readonly SynchronizationContext? _previousContext;

        /// <summary>Enters <paramref name="context"/>.</summary>
        /// <param name="context">The Room's context.</param>
        public Scope(RoomSynchronizationContext context)
        {
            _previousActive = _active;
            _previousContext = Current;
            _active = context;
            SetSynchronizationContext(context);
        }

        /// <inheritdoc/>
        public void Dispose()
        {
            _active = _previousActive;
            SetSynchronizationContext(_previousContext);
        }
    }
}
