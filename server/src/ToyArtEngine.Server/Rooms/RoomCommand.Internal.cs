using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>A continuation posted by the Room synchronization context (M10 §8.3): runs on the Room thread.</summary>
/// <param name="Callback">The continuation.</param>
/// <param name="State">Its state.</param>
internal sealed record GameContinuationCommand(SendOrPostCallback Callback, object? State) : RoomCommand;

/// <summary>The Level and Game World of a Level change finished loading off the Room thread (M10 §11.1 step 2).</summary>
/// <param name="Level">The new Level key.</param>
/// <param name="Reason">Why the Level changes.</param>
/// <param name="Info">The Level as the server reads it.</param>
/// <param name="WorldId">The new Game World id ("" when persistence is off).</param>
/// <param name="World">The loaded Game World, or null when persistence is off or the load failed.</param>
/// <param name="WorldLoadFailed">True when the Game World failed to load (TAE8938: no writes for it).</param>
/// <param name="Completion">Completed when the Room switched to the new Level (<c>ChangeLevelAsync</c>).</param>
/// <param name="ReuseWorld">True when the new Level runs the Game World the Room runs now: nothing was loaded, the in-memory World is kept.</param>
/// <param name="Critical">The Level Recipe's Critical Data, generated off the Room thread before posting (M12 §10.1); null when the Level has no critical steps.</param>
/// <param name="IntoOpenWorld">True when the new Level is an Open World Level and the Room is not its Room: nothing was loaded, the change is refused (M13 §11.1, TAE8958).</param>
internal sealed record LevelLoadedCommand(
    string Level,
    LevelChangeReason Reason,
    LevelInfo Info,
    string WorldId,
    GameWorldData? World,
    bool WorldLoadFailed,
    TaskCompletionSource? Completion,
    bool ReuseWorld = false,
    CriticalLoadResult? Critical = null,
    bool IntoOpenWorld = false) : RoomCommand;

/// <summary>The persistence writer committed (or gave up on) one of the Room's batches (M10 §10.6).</summary>
/// <param name="BatchId">The batch's id.</param>
/// <param name="Succeeded">False when the write failed twice (TAE8937); the records stay dirty.</param>
internal sealed record PersistenceCommittedCommand(long BatchId, bool Succeeded) : RoomCommand;

/// <summary>Graceful shutdown (M10 §10.7 step 2): final batch, Player saves, <c>Disconnect{serverShutdown}</c>, stop.</summary>
/// <param name="Done">Completed when the Room queued its final batch and disconnected its members.</param>
internal sealed record ShutdownCommand(TaskCompletionSource Done) : RoomCommand;
