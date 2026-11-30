using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The log messages of the auth feature (category <c>ToyArtEngine.Auth</c>), compiled by the
/// logging source generator. They carry ids and codes only, never usernames, passwords, hashes or
/// tokens (S2).
/// </summary>
internal static partial class AuthLog
{
    /// <summary>The auth logger of a service provider.</summary>
    /// <param name="loggerFactory">The host's logger factory.</param>
    /// <returns>The logger.</returns>
    public static ILogger Create(ILoggerFactory loggerFactory)
    {
        ArgumentNullException.ThrowIfNull(loggerFactory);
        return loggerFactory.CreateLogger(ToyArtLogCategories.ForCategory("auth"));
    }

    /// <summary>A successful sign-in.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Account {AccountId} signed in through {Provider}")]
    public static partial void SignedIn(ILogger logger, string accountId, string provider);

    /// <summary>A rejected sign-in.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} sign-in through {Provider} failed")]
    public static partial void SignInFailed(ILogger logger, string code, string provider);

    /// <summary>A reused refresh token revoked its Session.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} a used refresh token was presented again; Session {SessionId} of Account {AccountId} is revoked")]
    public static partial void RefreshReused(ILogger logger, string code, string? sessionId, string? accountId);

    /// <summary>A sign-out.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Session {SessionId} signed out")]
    public static partial void SignedOut(ILogger logger, string sessionId);

    /// <summary>The ephemeral signing key of Development and Testing.</summary>
    [LoggerMessage(Level = LogLevel.Warning, Message = "ToyArt:Auth:SigningKey is not set; using a random key for this process: access tokens do not survive a restart; refresh cookies do.")]
    public static partial void EphemeralSigningKey(ILogger logger);
}
