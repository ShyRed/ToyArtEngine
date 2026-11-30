namespace ToyArtEngine.Server;

/// <summary><c>ToyArt:Storage</c>: the SQLite file and the blob folder.</summary>
public sealed class StorageOptions
{
    /// <summary>SQLite file; relative to the content root. Default "toyart.db".</summary>
    public string DatabasePath { get; set; } = "toyart.db";

    /// <summary>Blob folder for uploads (never inside the web root); relative to the content root. Default "toyart-data".</summary>
    public string DataRoot { get; set; } = "toyart-data";
}

/// <summary><c>ToyArt:Auth</c>: token signing, password hashing, lockout and admin bootstrap.</summary>
public sealed class AuthOptions
{
    /// <summary>Base64 HMAC key, at least 32 bytes after decoding. Required outside Development/Testing (TAE8501).</summary>
    public string? SigningKey { get; set; }

    /// <summary>Optional previous key, still accepted for validation (key rotation).</summary>
    public string? PreviousSigningKey { get; set; }

    /// <summary>Lifetime of an access token. Default 15 minutes.</summary>
    public TimeSpan AccessTokenLifetime { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>Lifetime of a refresh token (and its cookie). Default 30 days.</summary>
    public TimeSpan RefreshTokenLifetime { get; set; } = TimeSpan.FromDays(30);

    /// <summary>PBKDF2 iterations; the validator rejects values below 600,000.</summary>
    public int PasswordIterations { get; set; } = 600_000;

    /// <summary>Minimum password length in UTF-16 code units; the validator rejects values below 10. Default 10.</summary>
    public int PasswordMinLength { get; set; } = 10;

    /// <summary>Consecutive failures before the first lockout. TUNED 5.</summary>
    public int LockoutThreshold { get; set; } = 5;

    /// <summary>First lockout; doubles per further failure up to LockoutMax. TUNED 30 s / 15 min.</summary>
    public TimeSpan LockoutBase { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>Longest lockout. TUNED 15 minutes.</summary>
    public TimeSpan LockoutMax { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>Usernames that receive the admin role when they sign in (bootstrap). Default empty.</summary>
    public List<string> Admins { get; set; } = [];

    /// <summary>Development only: every Account has the editor permission on the Project. Default true.</summary>
    public bool DevelopmentEditors { get; set; } = true;
}

/// <summary><c>ToyArt:Project</c>: the one Project this server hosts.</summary>
public sealed class ProjectOptions
{
    /// <summary>Project id: kebab segment [a-z0-9][a-z0-9-]{0,39}. Default "game".</summary>
    public string Id { get; set; } = "game";

    /// <summary>The Game's content folder (files mode: read/write; database mode: read-only base). Relative to the content root. Default null.</summary>
    public string? ContentRoot { get; set; }

    /// <summary>"files", "database" or null = files in Development, database otherwise.</summary>
    public string? Storage { get; set; }
}

/// <summary><c>ToyArt:Uploads</c>: upload limits.</summary>
public sealed class UploadOptions
{
    /// <summary>Largest accepted upload in bytes. Default 50 MiB.</summary>
    public long MaxBytes { get; set; } = 50L * 1024 * 1024;

    /// <summary>Largest accepted image side in pixels. Default 8192.</summary>
    public int MaxImageDimension { get; set; } = 8192;
}

/// <summary><c>ToyArt:RateLimits</c>: fixed one-minute windows.</summary>
public sealed class RateLimitOptions
{
    /// <summary>Requests per minute per client IP, all routes. TUNED 600.</summary>
    public int PerIpPerMinute { get; set; } = 600;

    /// <summary>Requests per minute per client IP on guest/register/login/refresh. TUNED 20.</summary>
    public int AuthPerIpPerMinute { get; set; } = 20;

    /// <summary>Requests per minute per Account on authenticated /api routes. TUNED 300.</summary>
    public int PerAccountPerMinute { get; set; } = 300;

    /// <summary>Uploads per minute per Account. TUNED 30.</summary>
    public int UploadsPerAccountPerMinute { get; set; } = 30;
}

/// <summary><c>ToyArt:Security</c>: security headers.</summary>
public sealed class SecurityOptions
{
    /// <summary>The Content-Security-Policy of served HTML (§6.1); null = the engine default.</summary>
    public string? ContentSecurityPolicy { get; set; }

    /// <summary>Send HSTS on HTTPS responses outside Development. Default true.</summary>
    public bool Hsts { get; set; } = true;
}

/// <summary><c>ToyArt:Client</c>: where the built client comes from.</summary>
public sealed class ClientOptions
{
    /// <summary>A folder with the built client (overrides an embedded client). Relative to the content root. Default null.</summary>
    public string? Directory { get; set; }
}

/// <summary><c>ToyArt:Dev</c>: Development-only settings.</summary>
public sealed class DevOptions
{
    /// <summary>Development: where Vite listens. Default "http://localhost:5173".</summary>
    public string ViteUrl { get; set; } = "http://localhost:5173";

    /// <summary>Development: command that starts Vite when ViteUrl does not answer; null = never start it.</summary>
    public string? ViteCommand { get; set; }

    /// <summary>Arguments of ViteCommand.</summary>
    public List<string> ViteArguments { get; set; } = [];

    /// <summary>Working directory of ViteCommand; relative to the content root.</summary>
    public string? ViteWorkingDirectory { get; set; }
}

/// <summary><c>ToyArt:Logging</c>: console log format.</summary>
public sealed class LoggingOptions
{
    /// <summary>JSON console logs; null = JSON outside Development.</summary>
    public bool? Json { get; set; }
}
