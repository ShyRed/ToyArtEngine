using System.Globalization;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// The <c>ToyArt:Realtime</c> part of <see cref="ToyArtOptionsValidator"/> (M09 contract §9.4): positive
/// numbers and spans, a known <c>Mode</c> and <c>ClientTeleports</c>, absolute <c>http(s)</c> origins,
/// and the values <c>Welcome</c> must be able to carry (tick rate, whole-metre Chunks, limits).
/// </summary>
internal static class RealtimeOptionsValidation
{
    /// <summary>The highest tick rate <c>Welcome.tickRateHz</c> allows.</summary>
    public const int MaxTickRateHz = 240;

    /// <summary>The smallest <c>MaxMessageBytes</c> (<c>Welcome.maxMessageBytes</c> minimum).</summary>
    public const int MinMessageBytes = 1024;

    /// <summary>Adds every realtime problem of <paramref name="options"/> to <paramref name="problems"/>.</summary>
    /// <param name="problems">The validator's problem list (paths relative to the "ToyArt" section).</param>
    /// <param name="options">The bound root options (tick rate and Chunk size are root keys).</param>
    public static void Collect(List<(string Path, string Message)> problems, ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(problems);
        ArgumentNullException.ThrowIfNull(options);
        var realtime = options.Realtime ?? new RealtimeOptions();

        if (options.TickRateHz > MaxTickRateHz)
        {
            problems.Add(("TickRateHz", Format($"must be at most {MaxTickRateHz} for realtime Rooms, got {options.TickRateHz}")));
        }

        if (options.ChunkSizeMeters > 0 && (options.ChunkSizeMeters != Math.Floor(options.ChunkSizeMeters) || options.ChunkSizeMeters > int.MaxValue))
        {
            problems.Add(("ChunkSizeMeters", Format($"must be a whole number of metres for the realtime protocol, got {options.ChunkSizeMeters}")));
        }

        if (ParseMode(realtime.Mode) is null)
        {
            problems.Add(("Realtime:Mode", $"must be \"{RealtimeOptions.RoomsMode}\" or \"{RealtimeOptions.SinglePlayerMode}\", got \"{realtime.Mode}\""));
        }

        RequirePositive(problems, "Realtime:MaxRooms", realtime.MaxRooms);
        RequirePositive(problems, "Realtime:MaxConnections", realtime.MaxConnections);
        RequirePositive(problems, "Realtime:EmptyRoomTimeout", realtime.EmptyRoomTimeout);
        RequirePositive(problems, "Realtime:ResumeGrace", realtime.ResumeGrace);
        RequirePositive(problems, "Realtime:HelloTimeout", realtime.HelloTimeout);
        RequirePositive(problems, "Realtime:HeartbeatInterval", realtime.HeartbeatInterval);
        RequirePositive(problems, "Realtime:Timeout", realtime.Timeout);
        RequirePositive(problems, "Realtime:SlowConsumerTimeout", realtime.SlowConsumerTimeout);
        RequirePositive(problems, "Realtime:MaxMessagesPerSecond", realtime.MaxMessagesPerSecond);
        RequireRange(problems, "Realtime:MaxMessageBytes", realtime.MaxMessageBytes, MinMessageBytes, int.MaxValue - 1);
        RequireRange(problems, "Realtime:MaxMessageDepth", realtime.MaxMessageDepth, 2, 256);
        RequireRange(problems, "Realtime:MaxComponentBytes", realtime.MaxComponentBytes, 1, RealtimeOptions.ComponentBytesLimit);

        if (realtime.HeartbeatInterval > TimeSpan.Zero && realtime.HeartbeatInterval < TimeSpan.FromMilliseconds(100))
        {
            problems.Add(("Realtime:HeartbeatInterval", "must be at least 100 ms"));
        }

        if (realtime.Timeout > TimeSpan.Zero && realtime.Timeout < TimeSpan.FromSeconds(1))
        {
            problems.Add(("Realtime:Timeout", "must be at least 1 second"));
        }

        var origins = realtime.AllowedOrigins ?? [];
        for (var index = 0; index < origins.Count; index++)
        {
            if (!IsOrigin(origins[index]))
            {
                problems.Add((
                    Format($"Realtime:AllowedOrigins:{index}"),
                    $"must be an absolute http(s)://host[:port] origin without a path, got \"{origins[index]}\""));
            }
        }

        var validation = realtime.Validation ?? new RealtimeValidationOptions();
        RequirePositive(problems, "Realtime:Validation:MaxSpeed", validation.MaxSpeed);
        RequirePositive(problems, "Realtime:Validation:SpeedTolerance", validation.SpeedTolerance);
        RequirePositive(problems, "Realtime:Validation:SpeedSlack", validation.SpeedSlack);
        RequirePositive(problems, "Realtime:Validation:TeleportDistance", validation.TeleportDistance);
        RequirePositive(problems, "Realtime:Validation:TeleportCooldown", validation.TeleportCooldown);
        RequirePositive(problems, "Realtime:Validation:MaxAltitude", validation.MaxAltitude);
        if (ParseAllowTeleports(validation.ClientTeleports) is null)
        {
            problems.Add((
                "Realtime:Validation:ClientTeleports",
                $"must be \"{RealtimeValidationOptions.AllowTeleports}\" or \"{RealtimeValidationOptions.DenyTeleports}\", got \"{validation.ClientTeleports}\""));
        }
    }

    /// <summary>True for <c>SinglePlayer</c>, false for <c>Rooms</c>, null for anything else (case-insensitive).</summary>
    /// <param name="mode">The configured mode.</param>
    /// <returns>Whether the server runs in single-player mode, or null when the value is unknown.</returns>
    public static bool? ParseMode(string? mode) =>
        string.Equals(mode, RealtimeOptions.RoomsMode, StringComparison.OrdinalIgnoreCase) ? false
        : string.Equals(mode, RealtimeOptions.SinglePlayerMode, StringComparison.OrdinalIgnoreCase) ? true
        : null;

    /// <summary>True for <c>Allow</c>, false for <c>Deny</c>, null for anything else (case-insensitive).</summary>
    /// <param name="value">The configured policy.</param>
    /// <returns>Whether teleport-flagged updates are accepted, or null when the value is unknown.</returns>
    public static bool? ParseAllowTeleports(string? value) =>
        string.Equals(value, RealtimeValidationOptions.AllowTeleports, StringComparison.OrdinalIgnoreCase) ? true
        : string.Equals(value, RealtimeValidationOptions.DenyTeleports, StringComparison.OrdinalIgnoreCase) ? false
        : null;

    /// <summary>True when <paramref name="value"/> is an absolute <c>http(s)://host[:port]</c> origin without path, query or fragment.</summary>
    /// <param name="value">A configured origin.</param>
    /// <returns>Whether it is an origin.</returns>
    public static bool IsOrigin(string? value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
        && uri.UserInfo.Length == 0
        && value!.TrimEnd('/').Length == (uri.Scheme + "://" + uri.Authority).Length
        && uri.Query.Length == 0
        && uri.Fragment.Length == 0;

    private static void RequirePositive(List<(string Path, string Message)> problems, string path, double value)
    {
        if (!(value > 0))
        {
            problems.Add((path, Format($"must be positive, got {value}")));
        }
    }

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
