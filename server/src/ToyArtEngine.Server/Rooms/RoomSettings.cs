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

    /// <summary>Interest Management on (M10 §7.1); false sends everything to everyone.</summary>
    public bool InterestEnabled { get; init; } = true;

    /// <summary>Chebyshev Chunk radius of Interest Management.</summary>
    public int InterestRadius { get; init; } = 2;

    /// <summary>Far Entities (Chunk distance ≥ 2) are sent every this many Ticks.</summary>
    public int FarUpdateInterval { get; init; } = 2;

    /// <summary>Farthest a requester may be from an Entity it asks to own (m).</summary>
    public double MaxOwnershipDistance { get; init; } = 4;

    /// <summary>Minimum ms between two owner changes of one Entity.</summary>
    public long OwnershipCooldownMs { get; init; } = 250;

    /// <summary>A held Entity without owned state for this many ms is released.</summary>
    public long HeldIdleTimeoutMs { get; init; } = 30_000;

    /// <summary>How long a Level change waits for every member, in ms.</summary>
    public long LevelReadyTimeoutMs { get; init; } = 30_000;

    /// <summary>Who may call <c>ChangeLevel</c>.</summary>
    public LevelChangePolicy LevelChange { get; init; } = LevelChangePolicy.Host;

    /// <summary>A Rule Handler not done after this many ms answers TAE8922.</summary>
    public long GameActionTimeoutMs { get; init; } = 10_000;

    /// <summary>Game Actions one Player may have running.</summary>
    public int MaxPendingActionsPerPlayer { get; init; } = 8;

    /// <summary>True when Game Worlds persist (<c>Persistence:Scope = Level</c>).</summary>
    public bool PersistenceEnabled { get; init; } = true;

    /// <summary>The flush period in ms.</summary>
    public long FlushIntervalMs { get; init; } = 10_000;

    /// <summary>Most Edit ops per Chunk.</summary>
    public int MaxEditOpsPerChunk { get; init; } = 4096;

    /// <summary>The nesting depth Game Action and Entity message payloads decode with (<c>Realtime:MaxMessageDepth</c>, invariant 3).</summary>
    public int MaxPayloadDepth { get; init; } = 12;

    /// <summary>Inventory slots.</summary>
    public int InventorySlots { get; init; } = 24;

    /// <summary>The default item catalog's max stack.</summary>
    public int DefaultMaxStack { get; init; } = 99;

    /// <summary>Quiet time after the last <c>CriticalParams</c> before a live preview regenerates (<c>Generation:LiveDebounce</c>, M12 §10.4).</summary>
    public long CriticalLiveDebounceMs { get; init; } = 300;

    /// <summary>The longest one critical step may run (<c>Generation:StepTimeout</c>); a Room waits at most this times the step count.</summary>
    public long CriticalStepTimeoutMs { get; init; } = 10_000;

    /// <summary>The Player Character capsule height for spawns at <c>spawnPoint</c> objects (<c>Generation:SpawnCharacterHeight</c>), in metres.</summary>
    public double CriticalSpawnCharacterHeight { get; init; } = GenerationOptions.DefaultSpawnCharacterHeight;

    /// <summary>Open World Rooms and the per-member send budget (M13 §11.3, §15).</summary>
    public OpenWorldRoomSettings OpenWorld { get; init; } = OpenWorldRoomSettings.Default;

    /// <summary>Edit permission, quota, brush size and compaction (<c>ToyArt:OpenWorld</c>, M13 §13).</summary>
    public Gameplay.Internal.WorldEdits.WorldEditSettings WorldEdits { get; init; } = Gameplay.Internal.WorldEdits.WorldEditSettings.Default;

    /// <summary>The Gameplay Kit's pickup tolerance, dialogue and build range in metres (<c>ToyArt:Gameplay</c>, M16 §18.3).</summary>
    public Gameplay.Internal.Kit.KitSettings Kit { get; init; } = Gameplay.Internal.Kit.KitSettings.Default;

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
            InterestEnabled = realtime.Interest.Enabled,
            InterestRadius = realtime.InterestRadius,
            FarUpdateInterval = realtime.FarUpdateInterval,
            MaxOwnershipDistance = realtime.MaxOwnershipDistance,
            OwnershipCooldownMs = (long)realtime.OwnershipCooldown.TotalMilliseconds,
            HeldIdleTimeoutMs = (long)realtime.HeldIdleTimeout.TotalMilliseconds,
            LevelReadyTimeoutMs = (long)realtime.LevelReadyTimeout.TotalMilliseconds,
            LevelChange = GameplayOptionsValidation.ParseLevelChange(realtime.LevelChange) ?? LevelChangePolicy.Host,
            GameActionTimeoutMs = (long)realtime.GameActionTimeout.TotalMilliseconds,
            MaxPendingActionsPerPlayer = realtime.MaxPendingActionsPerPlayer,
            MaxPayloadDepth = realtime.MaxMessageDepth,
            PersistenceEnabled = GameplayOptionsValidation.ParseScope(options.Persistence.Scope) ?? true,
            FlushIntervalMs = (long)options.Persistence.FlushInterval.TotalMilliseconds,
            MaxEditOpsPerChunk = options.Persistence.MaxEditOpsPerChunk,
            InventorySlots = options.Inventory.Slots,
            DefaultMaxStack = options.Inventory.DefaultMaxStack,
            CriticalLiveDebounceMs = (long)options.Generation.LiveDebounce.TotalMilliseconds,
            CriticalStepTimeoutMs = (long)options.Generation.StepTimeout.TotalMilliseconds,
            CriticalSpawnCharacterHeight = options.Generation.SpawnCharacterHeight,
            OpenWorld = OpenWorldRoomSettings.From(options),
            WorldEdits = Gameplay.Internal.WorldEdits.WorldEditSettings.From(options.OpenWorld),
            Kit = Gameplay.Internal.Kit.KitSettings.From(options.Gameplay ?? new GameplayKitOptions()),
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
