using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>The outcome of the sanity checks for one owned Entity state.</summary>
internal enum SanityVerdict
{
    /// <summary>Plausible: store it.</summary>
    Accept,

    /// <summary>The first placement of an unplaced Entity: store it, no movement check.</summary>
    Place,

    /// <summary>A teleport-flagged jump inside the cooldown rules: store it and start the cooldown.</summary>
    AcceptTeleport,

    /// <summary>Beyond <c>MaxAltitude</c>: Correction <c>outOfBounds</c>.</summary>
    OutOfBounds,

    /// <summary>A long jump without an allowed teleport: Correction <c>teleport</c>.</summary>
    Teleport,

    /// <summary>Faster than the speed limit: Correction <c>speed</c>.</summary>
    Speed,
}

/// <summary>
/// Steps 3–5 of the owned-update validation (M09 contract §9.8, SRV-17), as a pure function of the
/// stored Entity, the new state and the server time. Distances are compared in metres after
/// dequantizing both positions with the Room's Chunk size, so Chunk borders do not matter.
/// </summary>
internal static class SanityChecks
{
    /// <summary>The shortest time step the speed check assumes (updates in one Tick still move).</summary>
    public const long MinStepMs = 50;

    /// <summary>The longest time step the speed check allows (a stalled client does not earn a long jump).</summary>
    public const long MaxStepMs = 1000;

    /// <summary>Judges <paramref name="state"/> against what <paramref name="entity"/> last accepted.</summary>
    /// <param name="entity">The stored Entity (owned by the sender; step 2 already passed).</param>
    /// <param name="state">The Owner's new state.</param>
    /// <param name="nowMs">The server time of the Tick.</param>
    /// <param name="settings">The limits.</param>
    /// <returns>The verdict.</returns>
    public static SanityVerdict Check(ServerEntity entity, OwnedEntityState state, long nowMs, SanityCheckSettings settings)
    {
        ArgumentNullException.ThrowIfNull(entity);
        ArgumentNullException.ThrowIfNull(state);
        ArgumentNullException.ThrowIfNull(settings);
        if (entity.Transform is not { } last)
        {
            return SanityVerdict.Place;
        }

        var next = Quantization.DequantizePosition(state.Transform, settings.ChunkSizeMeters);
        if (Math.Abs(next.Y) > settings.MaxAltitude)
        {
            return SanityVerdict.OutOfBounds;
        }

        var previous = Quantization.DequantizePosition(last.ToNet(), settings.ChunkSizeMeters);
        var dx = next.X - previous.X;
        var dy = next.Y - previous.Y;
        var dz = next.Z - previous.Z;
        var distance = Math.Sqrt((dx * dx) + (dy * dy) + (dz * dz));
        var stepMs = Math.Clamp(nowMs - entity.LastAcceptedTimeMs, MinStepMs, MaxStepMs);
        var allowed = (settings.MaxSpeed * (stepMs / 1000.0) * settings.SpeedTolerance) + settings.SpeedSlack;

        if (state.Teleport && settings.AllowClientTeleports && CooldownPassed(entity, nowMs, settings))
        {
            return SanityVerdict.AcceptTeleport;
        }

        if (distance > settings.TeleportDistance && distance > allowed)
        {
            return SanityVerdict.Teleport;
        }

        return distance > allowed ? SanityVerdict.Speed : SanityVerdict.Accept;
    }

    /// <summary>The wire reason of a correcting verdict.</summary>
    /// <param name="verdict">A correcting verdict.</param>
    /// <returns>The Correction reason.</returns>
    public static CorrectionReason ReasonOf(SanityVerdict verdict) => verdict switch
    {
        SanityVerdict.OutOfBounds => CorrectionReason.OutOfBounds,
        SanityVerdict.Teleport => CorrectionReason.Teleport,
        SanityVerdict.Speed => CorrectionReason.Speed,
        _ => throw new ArgumentOutOfRangeException(nameof(verdict), verdict, "Not a correcting verdict."),
    };

    /// <summary>The metric and log name of a Correction reason.</summary>
    /// <param name="reason">The reason.</param>
    /// <returns><c>speed</c>, <c>teleport</c> or <c>outOfBounds</c>.</returns>
    public static string NameOf(CorrectionReason reason) => reason switch
    {
        CorrectionReason.Speed => "speed",
        CorrectionReason.Teleport => "teleport",
        _ => "outOfBounds",
    };

    private static bool CooldownPassed(ServerEntity entity, long nowMs, SanityCheckSettings settings) =>
        entity.LastTeleportTimeMs == long.MinValue || nowMs - entity.LastTeleportTimeMs >= settings.TeleportCooldownMs;
}
