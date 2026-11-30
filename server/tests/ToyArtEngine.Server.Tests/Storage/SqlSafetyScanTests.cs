using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Storage;

/// <summary>
/// Invariant S1 (§1): only <c>Storage/</c> touches SQLite, and every <c>CommandText</c> is one string
/// literal (no interpolation, no concatenation, no variable), so values can only reach SQL as
/// parameters. The one exception is the migration runner executing an embedded migration file.
/// </summary>
public sealed class SqlSafetyScanTests
{
    /// <summary>Allowed non-literal assignments: (file name, right-hand side).</summary>
    private static readonly (string File, string Expression)[] Allowed =
    [
        ("MigrationRunner.cs", "migration.Sql"),
    ];

    private static string ServerFolder => RepoPaths.Combine("server/src/ToyArtEngine.Server");

    private static IEnumerable<string> SourceFiles() =>
        Directory.EnumerateFiles(ServerFolder, "*.cs", SearchOption.AllDirectories)
            .Where(path => !IsUnder(path, "bin") && !IsUnder(path, "obj"));

    [Fact]
    public void OnlyStorageReferencesSqlite()
    {
        var offenders = SourceFiles()
            .Where(path => !IsUnder(path, "Storage"))
            .Where(path =>
            {
                var text = File.ReadAllText(path);
                return text.Contains("Microsoft.Data.Sqlite", StringComparison.Ordinal)
                    || text.Contains("CommandText", StringComparison.Ordinal)
                    || text.Contains("SqliteCommand", StringComparison.Ordinal);
            })
            .Select(path => Path.GetRelativePath(ServerFolder, path))
            .ToList();

        Assert.Empty(offenders);
    }

    [Fact]
    public void EveryCommandTextIsOneStringLiteral()
    {
        var violations = new List<string>();
        var assignments = 0;
        foreach (var path in SourceFiles())
        {
            var text = File.ReadAllText(path);
            var name = Path.GetFileName(path);
            if (text.Contains("new SqliteCommand(", StringComparison.Ordinal))
            {
                violations.Add($"{name}: new SqliteCommand(...) (use connection.CreateCommand())");
            }

            foreach (var expression in CommandTextAssignments(text))
            {
                assignments++;
                if (!IsSingleLiteral(expression) && !Allowed.Contains((name, expression)))
                {
                    violations.Add($"{name}: CommandText = {expression}");
                }
            }
        }

        Assert.Empty(violations);
        Assert.True(assignments > 10, "the scan found the repositories' CommandText assignments");
    }

    [Theory]
    [InlineData("\"SELECT 1;\"", true)]
    [InlineData("\"\"\"\n  SELECT $id;\n  \"\"\"", true)]
    [InlineData("@\"SELECT \"\"x\"\";\"", true)]
    [InlineData("$\"SELECT {id};\"", false)]
    [InlineData("\"SELECT \" + id", false)]
    [InlineData("sql", false)]
    [InlineData("\"a\" + \"b\"", false)]
    public void TheLiteralCheckRejectsInterpolationConcatenationAndVariables(string expression, bool expected) =>
        Assert.Equal(expected, IsSingleLiteral(expression));

    /// <summary>The right-hand side of every <c>CommandText = …;</c> (up to the statement's semicolon, literals respected).</summary>
    private static IEnumerable<string> CommandTextAssignments(string text)
    {
        var index = 0;
        while ((index = text.IndexOf("CommandText", index, StringComparison.Ordinal)) >= 0)
        {
            var position = index + "CommandText".Length;
            index = position;
            while (position < text.Length && char.IsWhiteSpace(text[position]))
            {
                position++;
            }

            if (position >= text.Length || text[position] != '=' || (position + 1 < text.Length && text[position + 1] == '='))
            {
                continue;
            }

            var start = position + 1;
            var end = StatementEnd(text, start);
            yield return text[start..end].Trim();
            index = end;
        }
    }

    /// <summary>The index of the semicolon ending the statement that starts at <paramref name="start"/>, skipping string literals.</summary>
    private static int StatementEnd(string text, int start)
    {
        var position = start;
        while (position < text.Length && text[position] != ';')
        {
            var literalEnd = LiteralEnd(text, position);
            position = literalEnd > position ? literalEnd : position + 1;
        }

        return position;
    }

    /// <summary>True when the expression is exactly one non-interpolated string literal.</summary>
    private static bool IsSingleLiteral(string expression)
    {
        var end = LiteralEnd(expression, 0);
        return end > 0 && end == expression.Length;
    }

    /// <summary>The index after a string literal starting at <paramref name="start"/> ("…", @"…" or """…"""), or <paramref name="start"/> when there is none.</summary>
    private static int LiteralEnd(string text, int start)
    {
        if (string.CompareOrdinal(text, start, "\"\"\"", 0, 3) == 0)
        {
            var close = text.IndexOf("\"\"\"", start + 3, StringComparison.Ordinal);
            return close < 0 ? text.Length : close + 3;
        }

        if (string.CompareOrdinal(text, start, "@\"", 0, 2) == 0)
        {
            var position = start + 2;
            while (position < text.Length)
            {
                if (text[position] == '"')
                {
                    if (position + 1 < text.Length && text[position + 1] == '"')
                    {
                        position += 2;
                        continue;
                    }

                    return position + 1;
                }

                position++;
            }

            return text.Length;
        }

        if (start < text.Length && text[start] == '"')
        {
            var position = start + 1;
            while (position < text.Length && text[position] != '"')
            {
                position += text[position] == '\\' ? 2 : 1;
            }

            return Math.Min(position + 1, text.Length);
        }

        return start;
    }

    private static bool IsUnder(string path, string folder) =>
        Path.GetRelativePath(ServerFolder, path).Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)[0] == folder;
}
