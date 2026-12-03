using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;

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
    internal const int MaxCriticalSteps = CriticalLimits.MaxCriticalSteps;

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
    internal ICriticalWorld CriticalWorld => OpenWorldCritical ?? (ICriticalWorld?)_criticalWorld ?? EmptyCriticalWorld.Instance;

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
        if (command.Critical is { Result: { Outputs.Count: > 0 } result } && ApplyCriticalOutputs(result) is { } invalid)
        {
            _criticalError = invalid;
            _criticalMessage = Unavailable(invalid);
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

    /// <summary>
    /// A message enqueued on a connection that was already dying is lost, and nothing replays it:
    /// a resumed member is marked as never sent, so the next Tick's <see cref="BroadcastCritical"/>
    /// sends the current state again (a duplicate revision is dropped by the client).
    /// </summary>
    partial void OnMemberResumedCritical(RoomMember member, long nowMs)
    {
        member.CriticalDelivery = RoomMember.CriticalNeverDelivered;
        CriticalRoomsLog.Redeliver(_logger, Id, member.Player.PlayerId, CriticalRevision);
    }

    /// <summary>
    /// The next revision of the Critical Data: its outputs replace the current ones (the error is
    /// gone). A <c>CriticalData</c> that breaks the schema's limits (the encoder would drop it) is not
    /// applied: the current state stays and the TAE8945 error is returned.
    /// </summary>
    /// <returns>Null when applied, else the error.</returns>
    private (string Code, string Message)? ApplyCriticalOutputs(CriticalChunkResult result)
    {
        var data = Data(result, CriticalRevision + 1);
        if (ProtocolValidation.Validate(data) is { } problem)
        {
            var error = ServerErrors.InvalidCriticalData("(every critical step)", result.Recipe, $"its CriticalData breaks the wire limits: {problem}");
            CriticalRoomsLog.GenerationFailed(_logger, error.Code, Id, result.Recipe, _criticalChunk.X, _criticalChunk.Z, error.What);
            return (error.Code, error.What);
        }

        CriticalRevision++;
        _criticalResult = result;
        _criticalError = null;
        _criticalWorld = new RoomCriticalWorld(CriticalRevision, _criticalChunk, result);
        _criticalMessage = data;
        _criticalDelivery++;
        return null;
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

    private CriticalData Data(CriticalChunkResult result, uint revision) => new()
    {
        WorldId = _criticalWorldId,
        Level = Level,
        ChunkX = _criticalChunk.X,
        ChunkZ = _criticalChunk.Z,
        Revision = revision,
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
        Code = CriticalLimits.WireCode(error.Code),
        Message = Truncate(CriticalLimits.WireMessage(error.Code, error.Message), 512),
    };

    private static string Truncate(string text, int length) => text.Length > length ? text[..length] : text;
}
