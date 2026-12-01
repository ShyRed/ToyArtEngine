using ToyArtEngine.Server.Configuration;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The validated <c>ToyArt</c> options a Room needs, read once and converted to the units its tick
/// loop uses (milliseconds, metres, parsed enums).
/// </summary>
internal sealed record RoomSettings
{
    /// <summary>True in single-player mode (SRV-29).</summary>
    public required bool SinglePlayer { get; init; }

    /// <summary>Seats per Room in Rooms mode (<c>MaxPlayersPerRoom</c>).</summary>
    public required int MaxPlayersPerRoom { get; init; }

    /// <summary>Open Rooms per process.</summary>
    public required int MaxRooms { get; init; }

    /// <summary>Server Ticks per second.</summary>
    public required int TickRateHz { get; init; }

    /// <summary>Chunk edge in whole metres.</summary>
    public required int ChunkSizeMeters { get; init; }

    /// <summary>Largest stored Component blob.</summary>
    public required int MaxComponentBytes { get; init; }

    /// <summary>Empty Rooms close after this many ms.</summary>
    public required long EmptyRoomTimeoutMs { get; init; }

    /// <summary>Dropped Players keep their seat this many ms.</summary>
    public required long ResumeGraceMs { get; init; }

    /// <summary>Skipped Snapshots for this many ms disconnect the connection.</summary>
    public required long SlowConsumerTimeoutMs { get; init; }

    /// <summary>The sanity checks of owned updates.</summary>
    public required SanityCheckSettings Checks { get; init; }

    /// <summary>The settings of <paramref name="options"/> (already validated at startup).</summary>
    /// <param name="options">The bound options.</param>
    /// <returns>The Room settings.</returns>
    public static RoomSettings From(ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var realtime = options.Realtime;
        var validation = realtime.Validation;
        return new RoomSettings
        {
            SinglePlayer = RealtimeOptionsValidation.ParseMode(realtime.Mode) ?? false,
            MaxPlayersPerRoom = options.MaxPlayersPerRoom,
            MaxRooms = realtime.MaxRooms,
            TickRateHz = options.TickRateHz,
            ChunkSizeMeters = (int)options.ChunkSizeMeters,
            MaxComponentBytes = Math.Min(realtime.MaxComponentBytes, RealtimeOptions.ComponentBytesLimit),
            EmptyRoomTimeoutMs = (long)realtime.EmptyRoomTimeout.TotalMilliseconds,
            ResumeGraceMs = (long)realtime.ResumeGrace.TotalMilliseconds,
            SlowConsumerTimeoutMs = (long)realtime.SlowConsumerTimeout.TotalMilliseconds,
            Checks = new SanityCheckSettings
            {
                MaxSpeed = validation.MaxSpeed,
                SpeedTolerance = validation.SpeedTolerance,
                SpeedSlack = validation.SpeedSlack,
                TeleportDistance = validation.TeleportDistance,
                AllowClientTeleports = RealtimeOptionsValidation.ParseAllowTeleports(validation.ClientTeleports) ?? true,
                TeleportCooldownMs = (long)validation.TeleportCooldown.TotalMilliseconds,
                MaxAltitude = validation.MaxAltitude,
                ChunkSizeMeters = (int)options.ChunkSizeMeters,
            },
        };
    }
}

/// <summary>The numbers of the owned-update sanity checks (§9.4 <c>Validation:*</c>), in metres and ms.</summary>
internal sealed record SanityCheckSettings
{
    /// <summary>m/s before the tolerance.</summary>
    public required double MaxSpeed { get; init; }

    /// <summary>Factor on <see cref="MaxSpeed"/>.</summary>
    public required double SpeedTolerance { get; init; }

    /// <summary>Metres added per update.</summary>
    public required double SpeedSlack { get; init; }

    /// <summary>A jump longer than this (m) counts as a teleport.</summary>
    public required double TeleportDistance { get; init; }

    /// <summary>Accept teleport-flagged updates (rate-limited by the cooldown).</summary>
    public required bool AllowClientTeleports { get; init; }

    /// <summary>Minimum ms between accepted teleports of one Entity.</summary>
    public required long TeleportCooldownMs { get; init; }

    /// <summary>Largest |y| in metres.</summary>
    public required double MaxAltitude { get; init; }

    /// <summary>Chunk edge in metres (to dequantize positions).</summary>
    public required int ChunkSizeMeters { get; init; }
}
