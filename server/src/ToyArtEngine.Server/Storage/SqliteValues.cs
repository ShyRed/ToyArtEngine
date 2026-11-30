using System.Globalization;
using Microsoft.Data.Sqlite;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// Conversions between C# values and the stored text forms of §8.1: timestamps as ISO 8601 UTC
/// (<c>"O"</c>), roles as sorted space-separated text, null as <c>DBNull</c>.
/// </summary>
internal static class SqliteValues
{
    /// <summary>SQLite's primary result code for a constraint violation (UNIQUE, PRIMARY KEY, CHECK, FOREIGN KEY).</summary>
    public const int ConstraintErrorCode = 19;

    /// <summary>A timestamp as stored: ISO 8601 UTC, e.g. <c>2026-11-30T12:00:00.0000000Z</c>.</summary>
    public static string FormatTime(DateTimeOffset value) =>
        value.UtcDateTime.ToString("O", CultureInfo.InvariantCulture);

    /// <summary>A stored timestamp.</summary>
    public static DateTimeOffset ParseTime(string text) =>
        DateTimeOffset.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);

    /// <summary>A nullable stored timestamp.</summary>
    public static DateTimeOffset? ParseOptionalTime(SqliteDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : ParseTime(reader.GetString(ordinal));

    /// <summary>A nullable text column.</summary>
    public static string? GetOptionalString(SqliteDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

    /// <summary>A nullable integer column.</summary>
    public static int? GetOptionalInt32(SqliteDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetInt32(ordinal);

    /// <summary>Roles as stored: distinct, sorted ordinally, space-separated ("admin editor player").</summary>
    public static string FormatRoles(IEnumerable<string> roles) =>
        string.Join(' ', roles.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal));

    /// <summary>Stored roles as a sorted list.</summary>
    public static IReadOnlyList<string> ParseRoles(string text) =>
        text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Order(StringComparer.Ordinal).ToArray();

    /// <summary>Adds a <c>$name</c> parameter; null becomes SQL NULL.</summary>
    public static void Add(SqliteCommand command, string name, object? value) =>
        command.Parameters.AddWithValue(name, value ?? DBNull.Value);

    /// <summary>True for a UNIQUE or PRIMARY KEY violation (and other constraint failures).</summary>
    public static bool IsConstraintViolation(SqliteException exception) =>
        exception.SqliteErrorCode == ConstraintErrorCode;
}
