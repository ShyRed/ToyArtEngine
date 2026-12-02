using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The Room's Critical Data (M12 contract §10.1, §10.2, §10.5): the outputs of its Level Recipe's
/// critical steps for the Level's Chunk, with a revision that starts at 1 per Level and grows with
/// every regeneration, or the error that made them unavailable. Members get <c>CriticalData</c> or
/// <c>CriticalUnavailable</c> right after <c>RoomJoined</c> and <c>LevelStart</c>, every member gets
/// a regeneration in the Tick it is applied, and a member that missed one (it was away) gets the
/// current state in the next Tick. A Level without a Level Recipe has no state and sends nothing
/// (invariant 8).
/// </summary>
internal sealed partial class Room
{
    /// <summary>The most critical steps a Level Recipe has (<c>CriticalData.outputs</c> holds 16).</summary>
    internal const int MaxCriticalSteps = 16;

    private CriticalChunkResult? _criticalResult;
    private (string Code, string Message)? _criticalError;
    private RoomCriticalWorld? _criticalWorld;
    private IProtocolMessage? _criticalMessage;
    private int _criticalDelivery;
    private string _criticalWorldId = "";
    private World.ChunkKey _criticalChunk;

    /// <summary>The revision of the applied Critical Data; 0 when the Room has none (tick thread and tests).</summary>
    internal uint CriticalRevision { get; private set; }

    /// <summary>The Room's Critical Data for Rule Handlers (<c>GameActionContext.Critical</c>); read on the Room thread only.</summary>
    internal ICriticalWorld CriticalWorld => (ICriticalWorld?)_criticalWorld ?? EmptyCriticalWorld.Instance;

    /// <summary>The error code that made the current Level's Critical Data unavailable; null when there is none.</summary>
    internal string? CriticalErrorCode => _criticalError?.Code;

    partial void OnLevelLoadedCritical(LevelLoadedCommand command, long nowMs)
    {
        EndPreviewForLevel();
        _criticalResult = null;
        _criticalError = null;
        _criticalWorld = null;
        _criticalMessage = null;
        CriticalRevision = 0;
        _nextCriticalSpawn = 0;
        _criticalWorldId = command.WorldId; // LevelInfo and WorldId switch right after this hook.
        _criticalChunk = command.Info.Chunk;
        _documentRevisionSeen = command.Info.DocumentRevision;
        if (command.Critical is { Result: { Outputs.Count: > 0 } result })
        {
            ApplyCriticalOutputs(result);
        }
        else if (command.Critical is { Result: null } failed)
        {
            _criticalError = (failed.ErrorCode ?? "", failed.ErrorMessage ?? "");
            _criticalMessage = Unavailable(_criticalError.Value);
        }

        _criticalDelivery++;
    }

    partial void OnMemberJoinedCritical(RoomMember member, long nowMs) => DeliverCritical(member);

    partial void OnMemberLevelStartedCritical(RoomMember member, long nowMs) => DeliverCritical(member);

    /// <summary>The next revision of the Critical Data: its outputs replace the current ones (the error is gone).</summary>
    private void ApplyCriticalOutputs(CriticalChunkResult result)
    {
        CriticalRevision++;
        _criticalResult = result;
        _criticalError = null;
        _criticalWorld = new RoomCriticalWorld(CriticalRevision, _criticalChunk, result);
        _criticalMessage = Data(result);
        _criticalDelivery++;
    }

    /// <summary>Sends the current Critical Data (or why it is unavailable) to every connected member that has not got it, except members still loading a new Level.</summary>
    private void BroadcastCritical()
    {
        foreach (var member in _members.Values)
        {
            if (member.CriticalDelivery != _criticalDelivery && !member.AwaitingLevelStart && ReferenceEquals(member.Player.Room, this))
            {
                DeliverCritical(member);
            }
        }
    }

    private void DeliverCritical(RoomMember member)
    {
        if (member.Client is not { } client)
        {
            return; // A dropped member gets it when it is back (BroadcastCritical).
        }

        member.CriticalDelivery = _criticalDelivery;
        if (_criticalMessage is { } message)
        {
            client.Send(message);
        }
    }

    private CriticalData Data(CriticalChunkResult result) => new()
    {
        WorldId = _criticalWorldId,
        Level = Level,
        ChunkX = _criticalChunk.X,
        ChunkZ = _criticalChunk.Z,
        Revision = CriticalRevision,
        Recipe = result.Recipe,
        Outputs = [.. result.Outputs.Select(step => new CriticalOutput
        {
            StepId = step.StepId,
            Generator = step.Generator,
            GeneratorVersion = step.GeneratorVersion,
            Seed = step.Seed,
            DataTag = step.Payload.DataTag,
            Payload = step.Payload.Bytes.ToArray(),
        })],
    };

    private CriticalUnavailable Unavailable((string Code, string Message) error) => new()
    {
        WorldId = _criticalWorldId,
        Level = Level,
        ChunkX = _criticalChunk.X,
        ChunkZ = _criticalChunk.Z,
        Revision = CriticalRevision,
        Code = error.Code,
        Message = error.Message.Length > 512 ? error.Message[..512] : error.Message,
    };
}
