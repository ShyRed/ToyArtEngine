using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace ToyArtEngine.Server.Auth;

/// <summary>The result of <see cref="PasswordHasher.Verify"/>.</summary>
/// <param name="Matches">True when the password matches the stored hash.</param>
/// <param name="NeedsRehash">True when it matches but the hash uses fewer iterations than configured.</param>
internal readonly record struct PasswordVerification(bool Matches, bool NeedsRehash);

/// <summary>
/// PBKDF2-HMAC-SHA256 password hashes (§9.2, S3): a 16-byte random salt, a 32-byte key, stored as
/// <c>pbkdf2-sha256$&lt;iterations&gt;$&lt;salt base64&gt;$&lt;key base64&gt;</c>. Passwords are compared
/// byte-exact as UTF-8 (no normalization) with a fixed-time compare.
/// </summary>
internal static class PasswordHasher
{
    /// <summary>The algorithm tag at the start of every stored hash.</summary>
    public const string Algorithm = "pbkdf2-sha256";

    /// <summary>The lowest iteration count the engine accepts (OWASP 2023 for PBKDF2-HMAC-SHA256).</summary>
    public const int MinimumIterations = 600_000;

    /// <summary>Salt length in bytes.</summary>
    public const int SaltBytes = 16;

    /// <summary>Derived key length in bytes.</summary>
    public const int KeyBytes = 32;

    /// <summary>
    /// A fixed hash with the minimum iterations that matches no password anyone types: verifying an
    /// unknown username against it costs the same work as a real check, so timing does not reveal
    /// whether the username exists (§9.3).
    /// </summary>
    public static readonly string DummyHash = Hash("toyart-dummy-password-never-matches", MinimumIterations, new byte[SaltBytes]);

    /// <summary>Hashes a password with a new random salt.</summary>
    /// <param name="password">The password.</param>
    /// <param name="iterations">PBKDF2 iterations (at least <see cref="MinimumIterations"/> in production).</param>
    /// <returns>The stored form.</returns>
    public static string Hash(string password, int iterations) =>
        Hash(password, iterations, RandomNumberGenerator.GetBytes(SaltBytes));

    /// <summary>Checks a password against a stored hash; a malformed hash never matches.</summary>
    /// <param name="password">The candidate password.</param>
    /// <param name="storedHash">The stored form.</param>
    /// <param name="configuredIterations">The iterations new hashes use; fewer in the stored hash means rehash.</param>
    /// <returns>Whether it matches, and whether the hash should be upgraded.</returns>
    public static PasswordVerification Verify(string password, string storedHash, int configuredIterations)
    {
        ArgumentNullException.ThrowIfNull(password);
        ArgumentNullException.ThrowIfNull(storedHash);
        if (!TryParse(storedHash, out var iterations, out var salt, out var expected))
        {
            return new PasswordVerification(false, false);
        }

        var actual = Derive(password, salt, iterations, expected.Length);
        var matches = CryptographicOperations.FixedTimeEquals(actual, expected);
        return new PasswordVerification(matches, matches && iterations < configuredIterations);
    }

    /// <summary>The iteration count of a stored hash, or null when it is malformed.</summary>
    /// <param name="storedHash">The stored form.</param>
    /// <returns>The iterations.</returns>
    public static int? IterationsOf(string storedHash) =>
        TryParse(storedHash, out var iterations, out _, out _) ? iterations : null;

    private static string Hash(string password, int iterations, byte[] salt)
    {
        ArgumentNullException.ThrowIfNull(password);
        ArgumentOutOfRangeException.ThrowIfLessThan(iterations, 1);
        var key = Derive(password, salt, iterations, KeyBytes);
        return string.Create(
            CultureInfo.InvariantCulture,
            $"{Algorithm}${iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(key)}");
    }

    private static byte[] Derive(string password, byte[] salt, int iterations, int length) =>
        Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, iterations, HashAlgorithmName.SHA256, length);

    private static bool TryParse(string storedHash, out int iterations, out byte[] salt, out byte[] key)
    {
        iterations = 0;
        salt = [];
        key = [];
        var parts = storedHash.Split('$');
        if (parts.Length != 4 || parts[0] != Algorithm ||
            !int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out iterations) || iterations < 1)
        {
            return false;
        }

        try
        {
            salt = Convert.FromBase64String(parts[2]);
            key = Convert.FromBase64String(parts[3]);
        }
        catch (FormatException)
        {
            return false;
        }

        return salt.Length > 0 && key.Length > 0;
    }
}
