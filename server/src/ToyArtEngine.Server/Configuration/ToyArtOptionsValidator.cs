using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// Validates <see cref="ToyArtOptions"/> once at startup (§3, S6). It collects <b>every</b> problem and
/// throws one TAE8503 that lists them as <c>- &lt;path&gt;: &lt;message&gt;</c> lines, so a Game Developer
/// fixes all of them in one go. Plain code, no data annotations (Native AOT).
/// </summary>
internal sealed partial class ToyArtOptionsValidator(IHostEnvironment environment) : IValidateOptions<ToyArtOptions>
{
    /// <summary>The lowest accepted PBKDF2 iteration count (§9.2, S3).</summary>
    public const int MinPasswordIterations = 600_000;

    /// <summary>The shortest accepted minimum password length.</summary>
    public const int MinPasswordLength = 10;

    /// <summary>The shortest accepted signing key, in bytes after base64 decoding.</summary>
    public const int MinSigningKeyBytes = 32;

    /// <inheritdoc/>
    /// <exception cref="ToyArtException">TAE8503 listing every problem; then TAE8961 for the <c>OpenWorld</c> section (M13 §11.3).</exception>
    public ValidateOptionsResult Validate(string? name, ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        var problems = Collect(options, environment);
        if (problems.Count > 0)
        {
            // A ToyArtException (not an OptionsValidationException) so startup fails with the TAE code (S6).
            throw ServerErrors.InvalidServerOptions(problems.Select(problem => $"- {problem.Path}: {problem.Message}"));
        }

        var openWorldProblems = OpenWorldOptionsValidation.Collect(options);
        if (openWorldProblems.Count > 0)
        {
            throw ServerErrors.InvalidOpenWorldOptions(openWorldProblems.Select(problem => $"- {problem.Path}: {problem.Message}"));
        }

        return ValidateOptionsResult.Success;
    }

    /// <summary>Every problem of the options, in a stable order (paths relative to the "ToyArt" section).</summary>
    /// <param name="options">The bound options.</param>
    /// <param name="environment">The host environment (decides the default Project storage mode).</param>
    /// <returns>The problems; empty when the options are valid.</returns>
    public static List<(string Path, string Message)> Collect(ToyArtOptions options, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(environment);
        var problems = new List<(string Path, string Message)>();

        RequirePositive(problems, "MaxPlayersPerRoom", options.MaxPlayersPerRoom);
        RequirePositive(problems, "MaxPlayersPerWorld", options.MaxPlayersPerWorld);
        RequirePositive(problems, "TickRateHz", options.TickRateHz);
        RequirePositive(problems, "ChunkSizeMeters", options.ChunkSizeMeters);

        RequireText(problems, "Storage:DatabasePath", options.Storage.DatabasePath);
        RequireText(problems, "Storage:DataRoot", options.Storage.DataRoot);

        ValidateAuth(problems, options.Auth);
        ValidateProject(problems, options.Project, environment);

        RequirePositive(problems, "Uploads:MaxBytes", options.Uploads.MaxBytes);
        RequirePositive(problems, "Uploads:MaxImageDimension", options.Uploads.MaxImageDimension);

        RequirePositive(problems, "RateLimits:PerIpPerMinute", options.RateLimits.PerIpPerMinute);
        RequirePositive(problems, "RateLimits:AuthPerIpPerMinute", options.RateLimits.AuthPerIpPerMinute);
        RequirePositive(problems, "RateLimits:PerAccountPerMinute", options.RateLimits.PerAccountPerMinute);
        RequirePositive(problems, "RateLimits:UploadsPerAccountPerMinute", options.RateLimits.UploadsPerAccountPerMinute);

        if (options.Security.ContentSecurityPolicy is { } csp && string.IsNullOrWhiteSpace(csp))
        {
            problems.Add(("Security:ContentSecurityPolicy", "must not be empty (leave it unset for the engine default)"));
        }

        if (!IsHttpUrl(options.Dev.ViteUrl))
        {
            problems.Add(("Dev:ViteUrl", $"must be an absolute http or https URL, got \"{options.Dev.ViteUrl}\""));
        }

        RealtimeOptionsValidation.Collect(problems, options);
        GameplayOptionsValidation.Collect(problems, options);
        GenerationOptionsValidation.Collect(problems, options);
        OperationsOptionsValidation.Collect(problems, options);
        return problems;
    }

    /// <summary>True when <paramref name="value"/> is set (not null, empty or white space).</summary>
    /// <param name="value">A configured key.</param>
    /// <returns>Whether a signing key is configured.</returns>
    public static bool IsConfigured(string? value) => !string.IsNullOrWhiteSpace(value);

    /// <summary>Decodes a base64 signing key; null when it is not base64.</summary>
    /// <param name="value">The configured key.</param>
    /// <returns>The key bytes, or null.</returns>
    public static byte[]? DecodeKey(string value)
    {
        ArgumentNullException.ThrowIfNull(value);
        var buffer = new byte[(value.Length * 3 / 4) + 3];
        return Convert.TryFromBase64String(value.Trim(), buffer, out var written) ? buffer[..written] : null;
    }

    private static void ValidateAuth(List<(string Path, string Message)> problems, AuthOptions auth)
    {
        ValidateKey(problems, "Auth:SigningKey", auth.SigningKey);
        ValidateKey(problems, "Auth:PreviousSigningKey", auth.PreviousSigningKey);
        RequirePositive(problems, "Auth:AccessTokenLifetime", auth.AccessTokenLifetime);
        RequirePositive(problems, "Auth:RefreshTokenLifetime", auth.RefreshTokenLifetime);
        if (auth.PasswordIterations < MinPasswordIterations)
        {
            problems.Add(("Auth:PasswordIterations", Format($"must be at least {MinPasswordIterations}, got {auth.PasswordIterations}")));
        }

        if (auth.PasswordMinLength < MinPasswordLength)
        {
            problems.Add(("Auth:PasswordMinLength", Format($"must be at least {MinPasswordLength}, got {auth.PasswordMinLength}")));
        }

        RequirePositive(problems, "Auth:LockoutThreshold", auth.LockoutThreshold);
        RequirePositive(problems, "Auth:LockoutBase", auth.LockoutBase);
        RequirePositive(problems, "Auth:LockoutMax", auth.LockoutMax);
    }

    private static void ValidateProject(List<(string Path, string Message)> problems, ProjectOptions project, IHostEnvironment environment)
    {
        if (project.Id is null || !ProjectIdPattern().IsMatch(project.Id))
        {
            problems.Add(("Project:Id", $"must match [a-z0-9][a-z0-9-]{{0,39}}, got \"{project.Id}\""));
        }

        if (project.Storage is not null and not ProjectStorageModes.Files and not ProjectStorageModes.Database)
        {
            problems.Add(("Project:Storage", $"must be \"files\", \"database\" or unset, got \"{project.Storage}\""));
        }
        else if (ProjectStorageModes.Resolve(project, environment) == ProjectStorageModes.Files && !IsConfigured(project.ContentRoot))
        {
            problems.Add(("Project:ContentRoot", "is required in files mode (the default in Development)"));
        }
    }

    private static void ValidateKey(List<(string Path, string Message)> problems, string path, string? value)
    {
        if (!IsConfigured(value))
        {
            return;
        }

        var key = DecodeKey(value!);
        if (key is null)
        {
            problems.Add((path, "is not valid base64"));
        }
        else if (key.Length < MinSigningKeyBytes)
        {
            problems.Add((path, Format($"must decode to at least {MinSigningKeyBytes} bytes, got {key.Length}")));
        }
    }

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

    private static void RequireText(List<(string Path, string Message)> problems, string path, string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            problems.Add((path, "must not be empty"));
        }
    }

    private static bool IsHttpUrl(string? value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,39}$", RegexOptions.CultureInvariant)]
    private static partial Regex ProjectIdPattern();
}
