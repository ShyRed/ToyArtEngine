using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Live regeneration of the Level Recipe (M12 contract §10.4, ADR 0084). An authorized
/// <c>CriticalParams</c> replaces the Room's preview and (re)starts the debounce; <c>LiveDebounce</c>
/// after the last one the Room asks the provider again (off its thread) with the preview's seed and
/// overrides, cancelling an older request. A result applies only when it answers the latest request:
/// the next revision goes to every member, and <c>CriticalParamsResult</c> to every requester folded
/// into it. A <c>CriticalParams</c> without a setting ends the preview (the document's setting is
/// regenerated the same way); a saved Level document or a Level change ends it silently.
/// </summary>
internal sealed partial class Room
{
    /// <summary>How often a Room with a live preview checks its Level document's revision, in ms.</summary>
    internal const long CriticalDocumentCheckIntervalMs = 1000;

    private readonly List<CriticalRequester> _waitingRequesters = [];
    private readonly List<CriticalRequester> _runningRequesters = [];
    private LevelRecipe? _previewRecipe;
    private long? _regenerateAtMs;
    private long _criticalSerial;
    private Action? _cancelRegeneration;
    private string _documentRevisionSeen = "";
    private long _nextDocumentCheckMs;
    private bool _documentCheckRunning;
    private bool _documentBaselinePending;

    /// <summary>True while a live preview replaces the Level document's Recipe setting (tick thread and tests).</summary>
    internal bool CriticalPreviewActive => _previewRecipe is not null;

    /// <summary>How many document revision checks the Room applied (tests).</summary>
    internal int CriticalDocumentChecks { get; private set; }

    /// <summary>How many regenerations the Room started (tests: the debounce folds quick changes).</summary>
    internal int CriticalRegenerations { get; private set; }

    partial void ApplyCriticalParams(CriticalParamsCommand command, long nowMs)
    {
        var message = command.Message;
        if (!_members.ContainsKey(command.Player.PlayerId))
        {
            Refuse(command, ToyArtErrorCodes.CriticalPreviewForbidden);
            return;
        }

        if (message.Level != Level)
        {
            Refuse(command, ToyArtErrorCodes.CriticalPreviewWrongLevel);
            return;
        }

        if (HostsOpenWorld)
        {
            // M13: an Open World Room keeps Critical Data per Chunk slot at pinned versions; a preview of
            // the home Chunk alone would leave the slots, brushes and Rule Handlers on the old data.
            Refuse(command, ToyArtErrorCodes.CriticalPreviewForbidden, "Live Preview is not available in an Open World Room");
            return;
        }

        LevelRecipe? recipe = null;
        if (message.Recipe is { } setting && (recipe = LevelRecipeReader.FromSetting(setting, [])) is null)
        {
            Refuse(command, ToyArtErrorCodes.InvalidLevelRecipe);
            return;
        }

        if (recipe is not null && _previewRecipe is null)
        {
            // A save since the Level loaded must not end the new preview: read the baseline at once.
            _documentBaselinePending = true;
            _nextDocumentCheckMs = nowMs;
        }

        _previewRecipe = recipe;
        _waitingRequesters.Add(new CriticalRequester(command.Player.PlayerId, command.Client, message.RequestId));
        _regenerateAtMs = nowMs + _settings.CriticalLiveDebounceMs;
    }

    partial void TickCritical(long nowMs)
    {
        if (_regenerateAtMs is { } due && nowMs >= due)
        {
            _regenerateAtMs = null;
            StartRegeneration();
        }

        if (!HostsOpenWorld)
        {
            CheckDocumentWhenDue(nowMs); // Open Worlds change Critical Data only through upgrades (§14.3).
        }

        BroadcastCritical();
    }

    partial void ApplyCriticalResult(CriticalResultCommand command, long nowMs)
    {
        if (command.Serial != _criticalSerial || command.Level != Level)
        {
            return; // Superseded by a newer request, or for a Level the Room left.
        }

        _cancelRegeneration = null;
        var requesters = _runningRequesters.ToList();
        _runningRequesters.Clear();
        if (command.Result is not { } result)
        {
            var code = command.Error?.Code ?? ToyArtErrorCodes.CriticalGeneratorFailed;
            requesters.ForEach(requester => Answer(requester, ok: false, code));
            return; // The previous Critical Data stays.
        }

        if (result.Outputs.Count > 0 || _criticalResult is not null)
        {
            if (ApplyCriticalOutputs(result) is { } invalid)
            {
                requesters.ForEach(requester => Answer(requester, ok: false, invalid.Code));
                return; // The previous Critical Data stays.
            }

            BroadcastCritical();
            CriticalRoomsLog.Regenerated(_logger, Id, CriticalRevision, Level, requesters.Count);
        }

        requesters.ForEach(requester => Answer(requester, ok: true, ""));
    }

    partial void OnMemberLeavingCritical(RoomMember member, long nowMs)
    {
        var playerId = member.Player.PlayerId;
        _waitingRequesters.RemoveAll(requester => requester.PlayerId == playerId);
        _runningRequesters.RemoveAll(requester => requester.PlayerId == playerId);
    }

    /// <summary>A Level change ends the preview: pending requests are answered TAE8949 and a running regeneration is cancelled.</summary>
    private void EndPreviewForLevel()
    {
        foreach (var requester in _waitingRequesters.Concat(_runningRequesters))
        {
            Answer(requester, ok: false, ToyArtErrorCodes.CriticalPreviewWrongLevel);
        }

        _waitingRequesters.Clear();
        _runningRequesters.Clear();
        _cancelRegeneration?.Invoke();
        _cancelRegeneration = null;
        _criticalSerial++; // A result still in flight is for the old Level.
        _previewRecipe = null;
        _regenerateAtMs = null;
        _documentCheckRunning = false;
        _documentBaselinePending = false;
    }

    /// <summary>Starts the regeneration the debounce allowed: older requests are cancelled and their requesters fold into this one.</summary>
    private void StartRegeneration()
    {
        _cancelRegeneration?.Invoke();
        var serial = ++_criticalSerial;
        CriticalRegenerations++;
        _runningRequesters.AddRange(_waitingRequesters);
        _waitingRequesters.Clear();
        var (level, chunk, worldId, preview) = (Level, LevelInfo.Chunk, WorldId, _previewRecipe);
        var cancellation = new CancellationTokenSource();
        _cancelRegeneration = () => CancelQuietly(cancellation);
        _ = Task.Run(async () =>
        {
            try
            {
                var recipe = preview ?? DocumentRecipe(level);
                if (recipe is null)
                {
                    Post(new CriticalResultCommand(serial, level, new CriticalChunkResult(chunk, "", [], 0, TimeSpan.Zero), null));
                    return;
                }

                var loaded = await RunCriticalAsync(Request(worldId, chunk, recipe), cancellation.Token).ConfigureAwait(false);
                var error = loaded.Result is null ? new CriticalGenerationException(loaded.ErrorCode ?? ToyArtErrorCodes.CriticalGeneratorFailed, loaded.ErrorMessage ?? "") : null;
                Post(new CriticalResultCommand(serial, level, loaded.Result, error));
            }
            catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
            {
                // Superseded: the newer request answers this one's requesters.
            }
            finally
            {
                cancellation.Dispose();
            }
        });
    }

    /// <summary>The Level document's current Recipe setting (off the Room thread); null when it names none or cannot be read.</summary>
    private LevelRecipe? DocumentRecipe(string level)
    {
        try
        {
            return Services.Levels.Get(level).Recipe;
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            return null;
        }
    }

    /// <summary>While a preview runs, reads the Level document's revision off the Room thread every <see cref="CriticalDocumentCheckIntervalMs"/>.</summary>
    private void CheckDocumentWhenDue(long nowMs)
    {
        if (_previewRecipe is null || _documentCheckRunning || nowMs < _nextDocumentCheckMs || !LevelInfo.FromDocument)
        {
            return;
        }

        _documentCheckRunning = true;
        var (level, activation, baseline) = (Level, LevelActivation, _documentBaselinePending);
        _ = Task.Run(() =>
        {
            string revision;
            try
            {
                revision = Services.Levels.Get(level).DocumentRevision;
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                revision = "";
            }

            Post(new CriticalDocumentCheckedCommand(level, activation, revision, baseline));
        });
    }

    /// <summary>
    /// A saved Level document (a revision other than the preview's baseline) ends the preview
    /// silently: the next load uses the saved setting. The first read of a preview only takes the
    /// baseline, so a save before the preview started never ends it; a save while a change waits
    /// for its regeneration keeps the preview too (that change is newer than the save).
    /// </summary>
    private void ApplyCriticalDocumentChecked(CriticalDocumentCheckedCommand command)
    {
        if (command.Level != Level || command.Activation != LevelActivation)
        {
            return; // Read for a Level the Room left.
        }

        _documentCheckRunning = false;
        _nextDocumentCheckMs = CurrentTimeMs + CriticalDocumentCheckIntervalMs;
        CriticalDocumentChecks++;
        if (_documentBaselinePending)
        {
            if (command.Baseline && command.DocumentRevision.Length > 0)
            {
                _documentRevisionSeen = command.DocumentRevision;
                _documentBaselinePending = false;
            }
            else if (!command.Baseline)
            {
                _nextDocumentCheckMs = CurrentTimeMs; // A read started for an earlier preview: read the baseline now.
            }

            return;
        }

        if (command.DocumentRevision.Length == 0 || command.DocumentRevision == _documentRevisionSeen)
        {
            return;
        }

        _documentRevisionSeen = command.DocumentRevision;
        if (_previewRecipe is not null && _waitingRequesters.Count == 0)
        {
            _previewRecipe = null;
            CriticalRoomsLog.PreviewEnded(_logger, Id, Level, command.DocumentRevision);
        }
    }

    private void Answer(CriticalRequester requester, bool ok, string code)
    {
        var client = _members.TryGetValue(requester.PlayerId, out var member) ? member.Client : requester.Client;
        client?.Send(new CriticalParamsResult { RequestId = requester.RequestId, Ok = ok, Code = CriticalLimits.WireCode(code), Revision = CriticalRevision });
    }

    private void Refuse(CriticalParamsCommand command, string code, string reason = "refused by the Room")
    {
        CriticalRoomsLog.PreviewRefused(_logger, code, command.Message.RequestId, command.Player.PlayerId, reason);
        command.Client.Send(new CriticalParamsResult { RequestId = command.Message.RequestId, Ok = false, Code = code, Revision = CriticalRevision });
    }

    private static void CancelQuietly(CancellationTokenSource cancellation)
    {
        try
        {
            cancellation.Cancel();
        }
        catch (ObjectDisposedException)
        {
            // The regeneration already finished.
        }
    }

    /// <summary>A Player waiting for the answer to one <c>CriticalParams</c>.</summary>
    /// <param name="PlayerId">The Player.</param>
    /// <param name="Client">The connection it was sent on (used when the Player is no member any more).</param>
    /// <param name="RequestId">The request id to answer.</param>
    private readonly record struct CriticalRequester(int PlayerId, IRoomClient Client, uint RequestId);
}
