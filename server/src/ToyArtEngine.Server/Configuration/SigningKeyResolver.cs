using System.Security.Cryptography;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// Resolves the access-token signing keys once (§3, SEC-10): a configured key is used as is; a
/// missing key in Development or Testing becomes a random 32-byte key per process (one warning);
/// a missing key in any other environment is TAE8501. The key is never logged (S2).
/// </summary>
/// <remarks>A DI singleton; MapToyArtEngine resolves it at startup so a missing key stops the server (S6).</remarks>
internal sealed partial class SigningKeyResolver
{
    /// <summary>The length of a generated key, in bytes.</summary>
    public const int EphemeralKeyBytes = 32;

    /// <summary>Resolves the keys from the options.</summary>
    /// <param name="options">The engine options (already validated, so configured keys decode).</param>
    /// <param name="environment">The host environment.</param>
    /// <param name="loggerFactory">Logs the warning about a generated key.</param>
    /// <exception cref="ToyArtException">TAE8501 when the key is missing outside Development and Testing.</exception>
    public SigningKeyResolver(IOptions<ToyArtOptions> options, IHostEnvironment environment, ILoggerFactory loggerFactory)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(environment);
        ArgumentNullException.ThrowIfNull(loggerFactory);
        var auth = options.Value.Auth;

        if (ToyArtOptionsValidator.IsConfigured(auth.SigningKey))
        {
            CurrentKey = ToyArtOptionsValidator.DecodeKey(auth.SigningKey!)
                ?? throw new InvalidOperationException("The signing key passed validation but does not decode.");
        }
        else if (environment.IsDevelopment() || environment.IsEnvironment("Testing"))
        {
            CurrentKey = RandomNumberGenerator.GetBytes(EphemeralKeyBytes);
            IsEphemeral = true;
            LogEphemeralKey(loggerFactory.CreateLogger(ToyArtLogCategories.Auth), environment.EnvironmentName);
        }
        else
        {
            throw ServerErrors.MissingSigningKey(environment.EnvironmentName);
        }

        PreviousKey = ToyArtOptionsValidator.IsConfigured(auth.PreviousSigningKey)
            ? ToyArtOptionsValidator.DecodeKey(auth.PreviousSigningKey!)
            : null;
    }

    /// <summary>The key new access tokens are signed with.</summary>
    public byte[] CurrentKey { get; }

    /// <summary>The previous key, still accepted when validating (key rotation), or null.</summary>
    public byte[]? PreviousKey { get; }

    /// <summary>True when <see cref="CurrentKey"/> was generated for this process (Development and Testing only, S10).</summary>
    public bool IsEphemeral { get; }

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "No ToyArt:Auth:SigningKey in {Environment}: using a random key for this process; access tokens do not survive a restart; refresh cookies do")]
    private static partial void LogEphemeralKey(ILogger logger, string environment);
}
