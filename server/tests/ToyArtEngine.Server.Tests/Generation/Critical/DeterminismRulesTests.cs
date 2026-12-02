using System.Globalization;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>
/// PROC-25, ADR 0082, M12 contract §4.4 and §9.3: the built-in Critical Generators and the critical
/// math helpers use none of the banned APIs. Comments are stripped; each hit names file and line.
/// </summary>
public sealed partial class DeterminismRulesTests
{
    /// <summary>The scanned folders, relative to the repository root.</summary>
    private static readonly string[] Folders =
    [
        "server/src/ToyArtEngine.Server/Generation/Critical/BuiltIn",
        "server/src/ToyArtEngine.Server/Generation/Critical/Math",
    ];

    /// <summary>Banned APIs (§4.4) with the reason shown on a hit.</summary>
    private static readonly (string Rule, Regex Pattern)[] Rules =
    [
        ("transcendental Math functions differ across runtimes", MathFunctions()),
        ("floating point types other than through CriticalParams.Scaled", FloatTypes()),
        ("System.Random is not the seeded, shared PRNG", SystemRandom()),
        ("clocks and the environment make output depend on when and where it runs", ClockAndEnvironment()),
        ("culture-dependent formatting and parsing", CultureDefault()),
        ("Guid.NewGuid is not seeded", NewGuid()),
        ("parallel work makes the order of results vary", Parallelism()),
        ("HashSet and Dictionary key or value iteration order is not part of the contract", HashOrder()),
        ("Math.Sqrt only through IntGeometry.Isqrt", SquareRoot()),
    ];

    [Fact]
    public void BuiltInGeneratorsAndMathUseNoBannedApi()
    {
        var hits = new List<string>();
        foreach (var folder in Folders)
        {
            var directory = RepoPaths.Combine(folder);
            Assert.True(Directory.Exists(directory), $"{folder} does not exist");
            foreach (var file in Directory.EnumerateFiles(directory, "*.cs", SearchOption.AllDirectories).Order(StringComparer.Ordinal))
            {
                var relative = Path.GetRelativePath(RepoPaths.Root, file).Replace('\\', '/');
                var allowSqrt = relative.EndsWith("/Math/IntGeometry.cs", StringComparison.Ordinal);
                hits.AddRange(Scan(File.ReadAllText(file), allowSqrt).Select(hit => $"{relative}:{hit}"));
            }
        }

        Assert.True(hits.Count == 0, "Banned APIs in Critical Generator code (ADR 0082):\n" + string.Join("\n", hits));
    }

    [Theory]
    [InlineData("var s = Math.Sin(angle);")]
    [InlineData("var p = MathF.Pow(2, x);")]
    [InlineData("var l = Math.Log10(x);")]
    [InlineData("float f = 1;")]
    [InlineData("var r = new Random(4);")]
    [InlineData("var r = System.Random.Shared;")]
    [InlineData("var now = DateTime.UtcNow;")]
    [InlineData("var watch = Stopwatch.StartNew();")]
    [InlineData("var cores = Environment.ProcessorCount;")]
    [InlineData("var text = value.ToString();")]
    [InlineData("var n = int.Parse(text);")]
    [InlineData("var c = CultureInfo.CurrentCulture;")]
    [InlineData("var id = Guid.NewGuid();")]
    [InlineData("Parallel.For(0, 4, Work);")]
    [InlineData("await Task.Run(Work);")]
    [InlineData("var seen = new HashSet<int>();")]
    [InlineData("foreach (var key in map.Keys) { }")]
    [InlineData("var byName = new Dictionary<string, int>(StringComparer.Ordinal);")]
    [InlineData("IReadOnlyDictionary<string, int> byName = Lookup();")]
    [InlineData("foreach (var (stepId, payload) in context.Earlier) { }")]
    [InlineData("var first = context.Earlier.First();")]
    [InlineData("var root = Math.Sqrt(value);")]
    public void TheScannerFindsEachBannedApi(string line)
    {
        Assert.Single(Scan(line, allowSqrt: false));
    }

    [Theory]
    [InlineData("// Math.Sin is banned, float too")]
    [InlineData("/* DateTime.Now */ var x = 1;")]
    [InlineData("var text = value.ToString(CultureInfo.InvariantCulture);")]
    [InlineData("var n = int.Parse(text, CultureInfo.InvariantCulture);")]
    [InlineData("var half = HalfWidth(room);")]
    [InlineData("var m = Math.Max(a, b) + Math.Clamp(c, 0, 9) + Math.Abs(d);")]
    [InlineData("var sorted = new SortedDictionary<string, int>(StringComparer.Ordinal);")]
    [InlineData("if (context.Earlier.TryGetValue(stepId, out var payload)) { }")]
    [InlineData("var layout = context.Earlier[stepId];")]
    [InlineData("var layout = BuiltInInputs.Earlier<LayoutData>(context, Id, \"layout\", \"a layout step\");")]
    public void TheScannerIgnoresCommentsAndAllowedCalls(string line)
    {
        Assert.Empty(Scan(line, allowSqrt: false));
    }

    /// <summary>Every banned API in a source text, as "line: rule (text)".</summary>
    private static List<string> Scan(string source, bool allowSqrt)
    {
        var hits = new List<string>();
        var lines = StripComments(source).Split('\n');
        for (var index = 0; index < lines.Length; index++)
        {
            foreach (var (rule, pattern) in Rules)
            {
                if ((allowSqrt && rule.StartsWith("Math.Sqrt", StringComparison.Ordinal)) || !pattern.IsMatch(lines[index]))
                {
                    continue;
                }

                hits.Add(string.Create(CultureInfo.InvariantCulture, $"{index + 1}: {rule} ({lines[index].Trim()})"));
            }
        }

        return hits;
    }

    /// <summary>Blanks // and /* */ comments, keeping line breaks so line numbers stay right.</summary>
    private static string StripComments(string source) =>
        Comments().Replace(source, match => new string('\n', match.Value.Count(character => character == '\n')));

    [GeneratedRegex(@"//[^\n]*|/\*.*?\*/", RegexOptions.Singleline)]
    private static partial Regex Comments();

    [GeneratedRegex(@"\bMathF?\.(Sin|Cos|Tan|Asin|Acos|Atan|Atan2|Exp|Log\w*|Pow|Cbrt|FusedMultiplyAdd)\b")]
    private static partial Regex MathFunctions();

    [GeneratedRegex(@"\b(float|Single|Half)\b")]
    private static partial Regex FloatTypes();

    [GeneratedRegex(@"(\bnew\s+Random\s*\(|\bSystem\.Random\b|\bRandom\.Shared\b)")]
    private static partial Regex SystemRandom();

    [GeneratedRegex(@"\b(DateTime|DateTimeOffset|Stopwatch|Environment|TimeProvider)\b")]
    private static partial Regex ClockAndEnvironment();

    [GeneratedRegex(@"(\bCultureInfo\.CurrentCulture\b|\.ToString\(\s*\)|\b(int|uint|long|ulong|short|ushort|byte|double|decimal|Int32|UInt32|Int64|UInt64|Double|Decimal)\.(Try)?Parse\((?![^)]*InvariantCulture)[^)]*\))")]
    private static partial Regex CultureDefault();

    [GeneratedRegex(@"\bGuid\.NewGuid\b")]
    private static partial Regex NewGuid();

    [GeneratedRegex(@"\b(Parallel|Task\.Run|ThreadPool)\b")]
    private static partial Regex Parallelism();

    /// <summary>
    /// Hash-ordered collections: no HashSet or Dictionary (declared or iterated) at all, no
    /// <c>.Keys</c>/<c>.Values</c>, and the context's <c>Earlier</c> outputs only by key. A
    /// <c>foreach</c> over a variable cannot be typed lexically, so the types themselves are banned
    /// (lookups go through sorted lists or arrays; <c>SortedDictionary</c> is allowed).
    /// </summary>
    [GeneratedRegex(@"(\bHashSet\b|\b(I|IReadOnly|Concurrent)?Dictionary\b|\.Keys\b|\.Values\b|\.Earlier\b(?!\s*\.(TryGetValue|ContainsKey)\b|\s*\[|\s*<))")]
    private static partial Regex HashOrder();

    [GeneratedRegex(@"\bMath\.Sqrt\b")]
    private static partial Regex SquareRoot();
}
