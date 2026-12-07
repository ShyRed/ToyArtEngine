namespace ToyArtEngine.Server;

/// <summary>
/// <c>ToyArt:Hosting</c>: the network edge (M17 contract §3, §6): forwarded headers, the HTTPS
/// redirect and the LAN URL log.
/// </summary>
public sealed class HostingOptions
{
    /// <summary>
    /// Apply <c>X-Forwarded-For</c> and <c>X-Forwarded-Proto</c>. Null = the M06 rule
    /// (<c>ASPNETCORE_FORWARDEDHEADERS_ENABLED</c>).
    /// </summary>
    public bool? ForwardedHeaders { get; set; }

    /// <summary>Proxy IP addresses whose forwarded headers are trusted, besides loopback.</summary>
    public List<string> KnownProxies { get; set; } = [];

    /// <summary>Proxy networks in CIDR form (e.g. <c>"172.16.0.0/12"</c>) whose forwarded headers are trusted.</summary>
    public List<string> KnownNetworks { get; set; } = [];

    /// <summary>Redirect HTTP to HTTPS outside Development (except <c>/healthz</c> and <c>/readyz</c>). Default false.</summary>
    public bool HttpsRedirect { get; set; }

    /// <summary>Log the LAN URLs when an address binds all interfaces. Default true.</summary>
    public bool LogLanUrls { get; set; } = true;
}

/// <summary><c>ToyArt:Admin</c>: the admin API (M17 contract §3, §7, ADR 0112).</summary>
public sealed class AdminOptions
{
    /// <summary>The default <see cref="MaxImportBytes"/>: 1 GiB (TUNED).</summary>
    public const long DefaultMaxImportBytes = 1L << 30;

    /// <summary>Map the <c>/api/admin</c> routes. Default true.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Serve admin routes only on connections to this local port; null = every port.</summary>
    public int? Port { get; set; }

    /// <summary>Admin API Keys for scripts and metrics scrapers.</summary>
    public List<AdminApiKeyOptions> ApiKeys { get; set; } = [];

    /// <summary>Largest Project Archive an import accepts, in bytes. Default 1 GiB (TUNED).</summary>
    public long MaxImportBytes { get; set; } = DefaultMaxImportBytes;
}

/// <summary>One Admin API Key (<c>ToyArt:Admin:ApiKeys:&lt;n&gt;</c>).</summary>
public sealed class AdminApiKeyOptions
{
    /// <summary>Shown in the audit log as <c>"key:&lt;Name&gt;"</c>; <c>[a-z0-9-]{1,40}</c>.</summary>
    public string Name { get; set; } = "";

    /// <summary>The secret, at least 32 characters. Never logged.</summary>
    public string Key { get; set; } = "";
}

/// <summary><c>ToyArt:Backups</c>: scheduled backups and restore (M17 contract §3, §10, ADR 0113).</summary>
public sealed class BackupOptions
{
    /// <summary>Run the scheduler. Null = on outside Development.</summary>
    public bool? Enabled { get; set; }

    /// <summary>Backup folder; relative to the content root. Default <c>"toyart-backups"</c>.</summary>
    public string Directory { get; set; } = "toyart-backups";

    /// <summary>Time between scheduled backups. Default 6 h (TUNED).</summary>
    public TimeSpan Interval { get; set; } = TimeSpan.FromHours(6);

    /// <summary>Backups kept; older ones are pruned. Default 7 (TUNED).</summary>
    public int Keep { get; set; } = 7;

    /// <summary>A backup folder to restore at startup when the database file does not exist.</summary>
    public string? RestoreFrom { get; set; }
}

/// <summary><c>ToyArt:Audit</c>: the audit log (M17 contract §3, §9).</summary>
public sealed class AuditOptions
{
    /// <summary>Days an entry is kept. Default 90 (TUNED); 0 = keep forever.</summary>
    public int RetentionDays { get; set; } = 90;
}
