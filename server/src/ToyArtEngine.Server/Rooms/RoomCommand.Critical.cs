using ToyArtEngine.Server.Generation.Critical;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A <c>CriticalParams</c> the connection already authorized (Project editor, the Room's Level,
/// limits; M12 §10.4): the Room stores the preview and (re)starts the debounce.
/// </summary>
/// <param name="Player">The previewing Player.</param>
/// <param name="Client">Its connection (the <c>CriticalParamsResult</c> goes back on it).</param>
/// <param name="Message">The message: request id, Level and the setting (null ends the preview).</param>
internal sealed record CriticalParamsCommand(Player Player, IRoomClient Client, ToyArtEngine.Protocol.CriticalParams Message) : PlayerCommand(Player);

/// <summary>
/// A regeneration of the Room's Level Recipe finished or failed on a generation worker (M12 §10.4).
/// The Room applies it only when <paramref name="Serial"/> is its latest request for <paramref name="Level"/>.
/// </summary>
/// <param name="Serial">The Room's request serial (older results are ignored).</param>
/// <param name="Level">The Level the regeneration was for.</param>
/// <param name="Result">The outputs on success; null on failure.</param>
/// <param name="Error">The failure (TAE8944–TAE8947); null on success.</param>
internal sealed record CriticalResultCommand(long Serial, string Level, CriticalChunkResult? Result, CriticalGenerationException? Error) : RoomCommand;

/// <summary>
/// The Critical Data of a Level loaded off the Room thread (M12 §10.1), carried by
/// <see cref="LevelLoadedCommand"/>: the result, or the error the Room remembers for
/// <c>CriticalUnavailable</c>.
/// </summary>
/// <param name="Result">The outputs on success; null on failure.</param>
/// <param name="ErrorCode">The failure's code (e.g. TAE8944); null on success.</param>
/// <param name="ErrorMessage">The failure's message; null on success.</param>
internal sealed record CriticalLoadResult(CriticalChunkResult? Result, string? ErrorCode, string? ErrorMessage);

/// <summary>
/// The Level document's current revision, read off the Room thread while a live preview runs
/// (M12 §10.4): the first read of a preview is its baseline; a later revision other than the
/// baseline ends the preview silently.
/// </summary>
/// <param name="Level">The Level that was read.</param>
/// <param name="Activation">The Room's <c>LevelActivation</c> when the read started (a Level change since makes it stale).</param>
/// <param name="DocumentRevision">The document's revision ("" when it could not be read).</param>
/// <param name="Baseline">True for the read taken when a preview started (it never ends the preview).</param>
internal sealed record CriticalDocumentCheckedCommand(string Level, uint Activation, string DocumentRevision, bool Baseline) : RoomCommand;
