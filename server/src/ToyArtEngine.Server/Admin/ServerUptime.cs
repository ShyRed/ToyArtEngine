namespace ToyArtEngine.Server.Admin;

/// <summary>When this server process started serving (a DI singleton created when the host starts), for status and metrics.</summary>
/// <param name="time">The server clock.</param>
internal sealed class ServerUptime(TimeProvider time)
{
    /// <summary>The start time (UTC).</summary>
    public DateTimeOffset StartedAt { get; } = time.GetUtcNow();

    /// <summary>The time since <see cref="StartedAt"/>.</summary>
    public TimeSpan Uptime
    {
        get
        {
            var uptime = time.GetUtcNow() - StartedAt;
            return uptime < TimeSpan.Zero ? TimeSpan.Zero : uptime;
        }
    }
}
