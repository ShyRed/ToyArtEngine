using System.Security.Cryptography;
using System.Text;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// The pinned SHA-256 of every shipped migration (§8.2): a shipped migration is never edited, and
/// <c>MigrationHashesTests</c> fails when a file's text no longer matches. Add one entry per new
/// migration file; never change an existing one.
/// </summary>
internal static class MigrationHashes
{
    /// <summary>File name → lower-case hex SHA-256 of its UTF-8 text with LF line endings.</summary>
    public static IReadOnlyDictionary<string, string> Expected { get; } = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["0001_init.sql"] = "b2de6131915a6251a621bd2aed419b269208b271467ec34472ddf9160bfad4d4",
        ["0002_persistence.sql"] = "4dd7ac89a5cc7ac91c5bc0fe6947935d909bed6a215b4acd234748bae1d38cd7",
        ["0003_critical_cache.sql"] = "ea9c6aba12937f0169072850a3866959a234537faa6550e1fd0142235df61d02",
        ["0004_open_world.sql"] = "724d3a277ddfde7ae7d3af177f64c71250029bdc6ebd40a2f5522914da0770d1",
        ["0005_chunk_pin_generator.sql"] = "bdaeea12adb5eca861fa84a23a32dbcbcafe2ca2ad5156207d42fe9bec13850b",
        ["0006_flags.sql"] = "b3395918b228eec1c0dd5d67d98269cd73d2a56a319ac63677d50d0acf138a7e",
        ["0007_audit_log.sql"] = "6dba2bc9b7465d7ac65f66c141cb03acf798572e5d6e0e6c8f64860a5d770830",
    };

    /// <summary>The hash of a migration's text as pinned in <see cref="Expected"/>.</summary>
    /// <param name="sql">The migration text (line endings are normalized to LF first).</param>
    /// <returns>Lower-case hex SHA-256.</returns>
    public static string Compute(string sql)
    {
        ArgumentNullException.ThrowIfNull(sql);
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(sql.ReplaceLineEndings("\n"))));
    }
}
