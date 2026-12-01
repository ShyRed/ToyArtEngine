using System.Diagnostics.Metrics;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>The M10 instruments (contract §10.6, §15.3): Game Actions, ownership, delegation, Entity messages, interest and persistence.</summary>
public sealed partial class ToyArtMetrics
{
    /// <summary><c>toyart.gameplay.actions</c>: Game Actions handled (tags <c>action</c>, <c>outcome</c>: <c>ok</c> or the TAE / Game code).</summary>
    internal const string GameplayActions = "toyart.gameplay.actions";

    /// <summary><c>toyart.gameplay.action.duration</c>: time from the request to the result, in ms (tag <c>action</c>).</summary>
    internal const string GameplayActionDuration = "toyart.gameplay.action.duration";

    /// <summary><c>toyart.realtime.ownership</c>: ownership requests and releases (tag <c>outcome</c>: <c>granted</c>, <c>released</c>, or the denial code).</summary>
    internal const string RealtimeOwnership = "toyart.realtime.ownership";

    /// <summary><c>toyart.realtime.delegations</c>: delegated Entities assigned to a Player.</summary>
    internal const string RealtimeDelegations = "toyart.realtime.delegations";

    /// <summary><c>toyart.realtime.entity_messages</c>: Entity messages (tag <c>outcome</c>: <c>delivered</c>, <c>local</c>, <c>consumed</c>, <c>dropped</c>).</summary>
    internal const string RealtimeEntityMessages = "toyart.realtime.entity_messages";

    /// <summary><c>toyart.realtime.interest.relevant</c>: relevant Entities per member and Tick.</summary>
    internal const string RealtimeInterestRelevant = "toyart.realtime.interest.relevant";

    /// <summary><c>toyart.persistence.flush.duration</c>: duration of one committed batch, in ms.</summary>
    internal const string PersistenceFlushDuration = "toyart.persistence.flush.duration";

    /// <summary><c>toyart.persistence.batches</c>: committed persistence batches.</summary>
    internal const string PersistenceBatches = "toyart.persistence.batches";

    /// <summary><c>toyart.persistence.failures</c>: failed batch writes (TAE8937).</summary>
    internal const string PersistenceFailures = "toyart.persistence.failures";

    private readonly GameplayInstruments _gameplay;

    /// <summary>Records <c>toyart.gameplay.actions</c> and <c>toyart.gameplay.action.duration</c>.</summary>
    /// <param name="action">The action's name.</param>
    /// <param name="outcome"><c>"ok"</c> or the error code.</param>
    /// <param name="milliseconds">Time from the request to the result.</param>
    internal void RecordGameAction(string action, string outcome, double milliseconds)
    {
        var actionTag = new KeyValuePair<string, object?>("action", action);
        _gameplay.Actions.Add(1, actionTag, new KeyValuePair<string, object?>("outcome", outcome));
        _gameplay.ActionDuration.Record(milliseconds, actionTag);
    }

    /// <summary>Records <c>toyart.realtime.ownership</c>.</summary>
    /// <param name="outcome"><c>"granted"</c>, <c>"released"</c> or the denial code.</param>
    internal void RecordOwnership(string outcome) =>
        _gameplay.Ownership.Add(1, new KeyValuePair<string, object?>("outcome", outcome));

    /// <summary>Records <c>toyart.realtime.delegations</c>.</summary>
    internal void RecordDelegation() => _gameplay.Delegations.Add(1);

    /// <summary>Records <c>toyart.realtime.entity_messages</c>.</summary>
    /// <param name="outcome"><c>"delivered"</c>, <c>"local"</c>, <c>"consumed"</c> or <c>"dropped"</c>.</param>
    internal void RecordEntityMessage(string outcome) =>
        _gameplay.EntityMessages.Add(1, new KeyValuePair<string, object?>("outcome", outcome));

    /// <summary>Records <c>toyart.realtime.interest.relevant</c>.</summary>
    /// <param name="count">Relevant Entities of one member in one Tick.</param>
    internal void RecordInterestRelevant(int count) => _gameplay.InterestRelevant.Record(count);

    /// <summary>Records a committed batch (<c>toyart.persistence.batches</c>, <c>toyart.persistence.flush.duration</c>).</summary>
    /// <param name="milliseconds">How long the commit took.</param>
    internal void RecordPersistenceBatch(double milliseconds)
    {
        _gameplay.Batches.Add(1);
        _gameplay.FlushDuration.Record(milliseconds);
    }

    /// <summary>Records <c>toyart.persistence.failures</c>.</summary>
    internal void RecordPersistenceFailure() => _gameplay.Failures.Add(1);

    /// <summary>The M10 instruments of one meter.</summary>
    /// <param name="meter">The engine meter.</param>
    private sealed class GameplayInstruments(Meter meter)
    {
        public Counter<long> Actions { get; } = meter.CreateCounter<long>(GameplayActions, "{action}", "Game Actions handled.");

        public Histogram<double> ActionDuration { get; } = meter.CreateHistogram<double>(GameplayActionDuration, "ms", "Time from a Game Action request to its result.");

        public Counter<long> Ownership { get; } = meter.CreateCounter<long>(RealtimeOwnership, "{request}", "Ownership requests and releases.");

        public Counter<long> Delegations { get; } = meter.CreateCounter<long>(RealtimeDelegations, "{assignment}", "Delegated Entities assigned to a Player.");

        public Counter<long> EntityMessages { get; } = meter.CreateCounter<long>(RealtimeEntityMessages, "{message}", "Entity messages.");

        public Histogram<long> InterestRelevant { get; } = meter.CreateHistogram<long>(RealtimeInterestRelevant, "{entity}", "Relevant Entities per member and Tick.");

        public Histogram<double> FlushDuration { get; } = meter.CreateHistogram<double>(PersistenceFlushDuration, "ms", "Duration of one committed persistence batch.");

        public Counter<long> Batches { get; } = meter.CreateCounter<long>(PersistenceBatches, "{batch}", "Committed persistence batches.");

        public Counter<long> Failures { get; } = meter.CreateCounter<long>(PersistenceFailures, "{batch}", "Failed persistence batch writes.");
    }
}
