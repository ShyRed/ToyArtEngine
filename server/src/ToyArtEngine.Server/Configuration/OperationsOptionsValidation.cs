using System.Globalization;
using System.Net;
using System.Text.RegularExpressions;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// The M17 part of <see cref="ToyArtOptionsValidator"/> (contract §3): <c>ToyArt:Hosting</c>,
/// <c>ToyArt:Admin</c>, <c>ToyArt:Backups</c> and <c>ToyArt:Audit</c>. Every problem goes into the
/// one TAE8503. Messages name the path and never an Admin API Key value.
/// </summary>
internal static partial class OperationsOptionsValidation
{
    /// <summary>The shortest accepted Admin API Key, in characters.</summary>
    public const int MinApiKeyLength = 32;

    /// <summary>The smallest accepted <see cref="AdminOptions.MaxImportBytes"/>: 1 MiB.</summary>
    public const long MinImportBytes = 1L << 20;

    /// <summary>The shortest accepted <see cref="BackupOptions.Interval"/>.</summary>
    public static readonly TimeSpan MinBackupInterval = TimeSpan.FromMinutes(1);

    /// <summary>Adds every M17 problem of <paramref name="options"/> to <paramref name="problems"/>.</summary>
    /// <param name="problems">The validator's problem list.</param>
    /// <param name="options">The bound root options.</param>
    public static void Collect(List<(string Path, string Message)> problems, ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(problems);
        ArgumentNullException.ThrowIfNull(options);
        ValidateHosting(problems, options.Hosting ?? new HostingOptions());
        ValidateAdmin(problems, options.Admin ?? new AdminOptions());
        ValidateBackups(problems, options.Backups ?? new BackupOptions());
        var audit = options.Audit ?? new AuditOptions();
        if (audit.RetentionDays < 0)
        {
            problems.Add(("Audit:RetentionDays", Format($"must be 0 (keep forever) or more, got {audit.RetentionDays}")));
        }
    }

    private static void ValidateHosting(List<(string Path, string Message)> problems, HostingOptions hosting)
    {
        var proxies = hosting.KnownProxies ?? [];
        for (var index = 0; index < proxies.Count; index++)
        {
            if (!IPAddress.TryParse(proxies[index], out _))
            {
                problems.Add(($"Hosting:KnownProxies:{index}", $"must be an IP address, got \"{proxies[index]}\""));
            }
        }

        var networks = hosting.KnownNetworks ?? [];
        for (var index = 0; index < networks.Count; index++)
        {
            if (!IPNetwork.TryParse(networks[index], out _))
            {
                problems.Add(($"Hosting:KnownNetworks:{index}", $"must be a network in CIDR form (e.g. \"172.16.0.0/12\"), got \"{networks[index]}\""));
            }
        }
    }

    private static void ValidateAdmin(List<(string Path, string Message)> problems, AdminOptions admin)
    {
        if (admin.Port is { } port && port is < 1 or > 65535)
        {
            problems.Add(("Admin:Port", Format($"must be between 1 and 65535, got {port}")));
        }

        if (admin.MaxImportBytes < MinImportBytes)
        {
            problems.Add(("Admin:MaxImportBytes", Format($"must be at least {MinImportBytes} (1 MiB), got {admin.MaxImportBytes}")));
        }

        var names = new HashSet<string>(StringComparer.Ordinal);
        var keys = admin.ApiKeys ?? [];
        for (var index = 0; index < keys.Count; index++)
        {
            var key = keys[index] ?? new AdminApiKeyOptions();
            var path = $"Admin:ApiKeys:{index}";
            if (key.Name is null || !ApiKeyNamePattern().IsMatch(key.Name))
            {
                problems.Add(($"{path}:Name", $"must match [a-z0-9-]{{1,40}}, got \"{key.Name}\""));
            }
            else if (!names.Add(key.Name))
            {
                problems.Add(($"{path}:Name", $"\"{key.Name}\" is used by another Admin API Key"));
            }

            // Never the value: only its length when too short.
            if ((key.Key?.Length ?? 0) < MinApiKeyLength)
            {
                problems.Add(($"{path}:Key", Format($"must be at least {MinApiKeyLength} characters")));
            }
        }
    }

    private static void ValidateBackups(List<(string Path, string Message)> problems, BackupOptions backups)
    {
        if (string.IsNullOrWhiteSpace(backups.Directory))
        {
            problems.Add(("Backups:Directory", "must not be empty"));
        }

        if (backups.Interval < MinBackupInterval)
        {
            problems.Add(("Backups:Interval", Format($"must be at least 1 minute, got {backups.Interval}")));
        }

        if (backups.Keep < 1)
        {
            problems.Add(("Backups:Keep", Format($"must be at least 1, got {backups.Keep}")));
        }
    }

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);

    [GeneratedRegex("^[a-z0-9-]{1,40}$", RegexOptions.CultureInvariant)]
    private static partial Regex ApiKeyNamePattern();
}
