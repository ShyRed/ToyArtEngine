using System.Reflection;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Diagnostics;

/// <summary>§15: every server code has a docs/errors.md heading, lies in TAE85xx–89xx and answers one HTTP status.</summary>
public sealed partial class ErrorCodeDocsTests
{
    /// <summary>Codes shared with TS catalogs from earlier milestones; exempt from the server range by name.</summary>
    private static readonly string[] SharedCodes =
    [
        nameof(ToyArtErrorCodes.InvalidSeedPart),
        nameof(ToyArtErrorCodes.InvalidSeedString),
        nameof(ToyArtErrorCodes.InvalidRandomArguments),
    ];

    private static IEnumerable<(string Name, string Code)> AllCodes() =>
        typeof(ToyArtErrorCodes)
            .GetFields(BindingFlags.Public | BindingFlags.Static)
            .Where(field => field.IsLiteral)
            .Select(field => (field.Name, (string)field.GetRawConstantValue()!));

    private static IEnumerable<string> ServerCodes() =>
        AllCodes().Where(entry => !SharedCodes.Contains(entry.Name)).Select(entry => entry.Code);

    [Fact]
    public void EveryCodeHasAHeadingAndAnAnchor()
    {
        var docs = File.ReadAllText(RepoPaths.Combine("docs/errors.md"));
        var headings = Heading().Matches(docs).Select(match => match.Groups[1].Value).ToHashSet(StringComparer.Ordinal);

        foreach (var (name, code) in AllCodes())
        {
            Assert.True(headings.Contains(code), $"docs/errors.md has no \"## {code} …\" heading ({name}).");
            Assert.Contains($"<a id=\"{code.ToLowerInvariant()}\"></a>", docs, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void ServerCodesLieInTheServerRangeAndAreUnique()
    {
        var codes = ServerCodes().ToList();

        Assert.All(codes, code => Assert.Matches("^TAE8[5-9][0-9]{2}$", code));
        Assert.Equal(codes.Count, codes.Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public void EveryServerCodeAnswersAStatus() =>
        Assert.Equal(
            ServerCodes().Order(StringComparer.Ordinal),
            ServerErrors.CodesWithStatus.Order(StringComparer.Ordinal));

    [Fact]
    public void AProblemCarriesTheCodeTitleStatusAndDocsLink()
    {
        var problem = ProblemResults.Create(ServerErrors.WeakPassword(), [new ToyArtProblemItem("password", "must have at least 10 characters")]);

        Assert.Equal("TAE8603", problem.Code);
        Assert.Equal("Weak password", problem.Title);
        Assert.Equal(422, problem.Status);
        Assert.Equal("https://github.com/ShyRed/ToyArtEngine/blob/main/docs/errors.md#tae8603", problem.Type);
        Assert.StartsWith("The password does not meet the password policy.\nWhy: ", problem.Detail, StringComparison.Ordinal);
        Assert.Contains("\nFix: ", problem.Detail, StringComparison.Ordinal);
        Assert.Single(problem.Problems!);
    }

    [GeneratedRegex(@"^## (TAE\d{4}) ", RegexOptions.Multiline)]
    private static partial Regex Heading();
}
