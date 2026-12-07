using System.Globalization;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// The M10 part of <see cref="ToyArtOptionsValidator"/> (contract §10.1, §15.4): Interest Management,
/// ownership, the Level flow, Game Actions, persistence and inventories. Every problem goes into the
/// one TAE8503.
/// </summary>
internal static class GameplayOptionsValidation
{
    /// <summary>The most inventory slots (the <c>InventoryChanged.slots</c> limit).</summary>
    public const int MaxInventorySlots = 1024;

    /// <summary>Adds every M10 problem of <paramref name="options"/> to <paramref name="problems"/>.</summary>
    /// <param name="problems">The validator's problem list.</param>
    /// <param name="options">The bound root options.</param>
    public static void Collect(List<(string Path, string Message)> problems, ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(problems);
        ArgumentNullException.ThrowIfNull(options);
        var realtime = options.Realtime ?? new RealtimeOptions();
        RequireRange(problems, "Realtime:InterestRadius", realtime.InterestRadius, 1, 64);
        RequireRange(problems, "Realtime:FarUpdateInterval", realtime.FarUpdateInterval, 1, 1000);
        RequireRange(problems, "Realtime:DistantUpdateInterval", realtime.DistantUpdateInterval, Math.Max(1, realtime.FarUpdateInterval), 1000);
        var bandwidth = realtime.Bandwidth ?? new RealtimeBandwidthOptions();
        if (bandwidth.BytesPerSecond < 1024)
        {
            problems.Add(("Realtime:Bandwidth:BytesPerSecond", Format($"must be at least 1024, got {bandwidth.BytesPerSecond}")));
        }

        if (!(realtime.MaxOwnershipDistance > 0))
        {
            problems.Add(("Realtime:MaxOwnershipDistance", Format($"must be positive, got {realtime.MaxOwnershipDistance}")));
        }

        if (realtime.OwnershipCooldown < TimeSpan.Zero)
        {
            problems.Add(("Realtime:OwnershipCooldown", Format($"must not be negative, got {realtime.OwnershipCooldown}")));
        }

        RequirePositive(problems, "Realtime:HeldIdleTimeout", realtime.HeldIdleTimeout);
        RequirePositive(problems, "Realtime:LevelReadyTimeout", realtime.LevelReadyTimeout);
        RequirePositive(problems, "Realtime:GameActionTimeout", realtime.GameActionTimeout);
        RequireRange(problems, "Realtime:MaxPendingActionsPerPlayer", realtime.MaxPendingActionsPerPlayer, 1, 1024);
        if (ParseLevelChange(realtime.LevelChange) is null)
        {
            problems.Add((
                "Realtime:LevelChange",
                $"must be \"{RealtimeOptions.HostLevelChange}\", \"{RealtimeOptions.AnyPlayerLevelChange}\" or \"{RealtimeOptions.ServerOnlyLevelChange}\", got \"{realtime.LevelChange}\""));
        }

        var persistence = options.Persistence ?? new PersistenceOptions();
        if (ParseScope(persistence.Scope) is null)
        {
            problems.Add(("Persistence:Scope", $"must be \"{PersistenceOptions.LevelScope}\" or \"{PersistenceOptions.NoScope}\", got \"{persistence.Scope}\""));
        }

        if (persistence.FlushInterval < TimeSpan.FromSeconds(1))
        {
            problems.Add(("Persistence:FlushInterval", Format($"must be at least 1 second, got {persistence.FlushInterval}")));
        }

        RequirePositive(problems, "Persistence:ShutdownTimeout", persistence.ShutdownTimeout);
        RequireRange(problems, "Persistence:MaxEditOpsPerChunk", persistence.MaxEditOpsPerChunk, 1, int.MaxValue);

        var inventory = options.Inventory ?? new InventoryOptions();
        RequireRange(problems, "Inventory:Slots", inventory.Slots, 1, MaxInventorySlots);
        RequireRange(problems, "Inventory:DefaultMaxStack", inventory.DefaultMaxStack, 1, int.MaxValue);

        var kit = options.Gameplay ?? new GameplayKitOptions();
        RequireDistance(problems, "Gameplay:PickupTolerance", kit.PickupTolerance);
        RequireDistance(problems, "Gameplay:DialogueRange", kit.DialogueRange);
        RequireDistance(problems, "Gameplay:BuildRange", kit.BuildRange);
    }

    private static void RequireDistance(List<(string Path, string Message)> problems, string path, double value)
    {
        if (!double.IsFinite(value) || value < 0)
        {
            problems.Add((path, Format($"must be a finite distance of at least 0 m, got {value}")));
        }
    }

    /// <summary>The Level change policy, or null when unknown (case-insensitive).</summary>
    /// <param name="value">The configured value.</param>
    /// <returns>The policy.</returns>
    public static LevelChangePolicy? ParseLevelChange(string? value) =>
        string.Equals(value, RealtimeOptions.HostLevelChange, StringComparison.OrdinalIgnoreCase) ? LevelChangePolicy.Host
        : string.Equals(value, RealtimeOptions.AnyPlayerLevelChange, StringComparison.OrdinalIgnoreCase) ? LevelChangePolicy.AnyPlayer
        : string.Equals(value, RealtimeOptions.ServerOnlyLevelChange, StringComparison.OrdinalIgnoreCase) ? LevelChangePolicy.ServerOnly
        : null;

    /// <summary>True for <c>Level</c> (persist), false for <c>None</c>, null for anything else (case-insensitive).</summary>
    /// <param name="value">The configured scope.</param>
    /// <returns>Whether Game Worlds persist.</returns>
    public static bool? ParseScope(string? value) =>
        string.Equals(value, PersistenceOptions.LevelScope, StringComparison.OrdinalIgnoreCase) ? true
        : string.Equals(value, PersistenceOptions.NoScope, StringComparison.OrdinalIgnoreCase) ? false
        : null;

    private static void RequirePositive(List<(string Path, string Message)> problems, string path, TimeSpan value)
    {
        if (value <= TimeSpan.Zero)
        {
            problems.Add((path, Format($"must be positive, got {value}")));
        }
    }

    private static void RequireRange(List<(string Path, string Message)> problems, string path, int value, int min, int max)
    {
        if (value < min || value > max)
        {
            problems.Add((path, Format($"must be between {min} and {max}, got {value}")));
        }
    }

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}

/// <summary>Who may change a Room's Level with the built-in <c>ChangeLevel</c> action (§8.6).</summary>
internal enum LevelChangePolicy
{
    /// <summary>The Room's host.</summary>
    Host,

    /// <summary>Every Player.</summary>
    AnyPlayer,

    /// <summary>Only Rule Handlers (<c>IGameRoom.ChangeLevelAsync</c>).</summary>
    ServerOnly,
}
