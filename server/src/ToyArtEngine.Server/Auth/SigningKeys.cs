using System.Security.Cryptography;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// The HMAC keys of access tokens (§3, SEC-10): the configured <c>Auth:SigningKey</c> signs and
/// validates, <c>Auth:PreviousSigningKey</c> only validates (key rotation). Without a configured key,
/// Development and Testing get a random 32-byte key per process (one warning); every other
/// environment fails with TAE8501. Keys are never logged (S2).
/// </summary>
internal sealed class SigningKeys
{
    /// <summary>The shortest accepted key in bytes.</summary>
    public const int MinimumKeyBytes = 32;

    /// <summary>Resolves the keys from the options; throws TAE8501 or TAE8503 at startup.</summary>
    /// <param name="options">The engine options.</param>
    /// <param name="environment">The host environment.</param>
    /// <param name="loggerFactory">Logs the ephemeral-key warning.</param>
    public SigningKeys(IOptions<ToyArtOptions> options, IHostEnvironment environment, ILoggerFactory loggerFactory)
    {
        var auth = options.Value.Auth;
        if (string.IsNullOrEmpty(auth.SigningKey))
        {
            if (!environment.IsDevelopment() && !environment.IsEnvironment("Testing"))
            {
                throw ServerErrors.MissingSigningKey(environment.EnvironmentName);
            }

            Current = RandomNumberGenerator.GetBytes(MinimumKeyBytes);
            AuthLog.EphemeralSigningKey(AuthLog.Create(loggerFactory));
        }
        else
        {
            Current = Decode(auth.SigningKey, "SigningKey");
        }

        Previous = string.IsNullOrEmpty(auth.PreviousSigningKey) ? null : Decode(auth.PreviousSigningKey, "PreviousSigningKey");
    }

    /// <summary>Keys given directly (tests).</summary>
    /// <param name="current">The signing key.</param>
    /// <param name="previous">An older key still accepted, or null.</param>
    public SigningKeys(byte[] current, byte[]? previous = null)
    {
        Current = current;
        Previous = previous;
    }

    /// <summary>The key that signs new tokens and validates them.</summary>
    public byte[] Current { get; }

    /// <summary>An older key that still validates tokens, or null.</summary>
    public byte[]? Previous { get; }

    private static byte[] Decode(string base64, string name)
    {
        byte[] key;
        try
        {
            key = Convert.FromBase64String(base64);
        }
        catch (FormatException)
        {
            throw ServerErrors.InvalidServerOptions([$"- ToyArt:Auth:{name}: must be base64"]);
        }

        return key.Length >= MinimumKeyBytes
            ? key
            : throw ServerErrors.InvalidServerOptions([$"- ToyArt:Auth:{name}: must decode to at least {MinimumKeyBytes} bytes"]);
    }
}
