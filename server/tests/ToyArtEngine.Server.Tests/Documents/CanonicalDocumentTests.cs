using System.Text;
using System.Text.Json;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Documents;

/// <summary>
/// M04 R1–R3 in C# (M06 §12): <see cref="CanonicalJson"/> reproduces every text of
/// <c>schemas/fixtures/canonical-json.json</c> and <see cref="CanonicalMessagePack"/> every byte string
/// and hash of <c>schemas/fixtures/document-binary.json</c>. The TS side checks the same fixtures
/// against <c>formatDocument</c> and <c>encodeDocumentBinary</c>, so both implementations agree.
/// </summary>
public sealed class CanonicalDocumentTests
{
    private static readonly JsonDocument CanonicalJsonFixture =
        JsonDocument.Parse(File.ReadAllBytes(RepoPaths.Combine("schemas/fixtures/canonical-json.json")));

    private static readonly JsonDocument BinaryFixture =
        JsonDocument.Parse(File.ReadAllBytes(RepoPaths.Combine("schemas/fixtures/document-binary.json")));

    public static TheoryData<string> CanonicalJsonCases() =>
        new(CanonicalJsonFixture.RootElement.GetProperty("cases").EnumerateArray().Select(c => c.GetProperty("name").GetString()!));

    public static TheoryData<string> BinaryVectors() =>
        new(BinaryFixture.RootElement.GetProperty("vectors").EnumerateArray().Select(v => v.GetProperty("name").GetString()!));

    [Theory]
    [MemberData(nameof(CanonicalJsonCases))]
    public void CanonicalJsonMatchesTheSharedVector(string name)
    {
        var testCase = FindByName(CanonicalJsonFixture.RootElement.GetProperty("cases"), name);
        if (testCase.TryGetProperty("error", out var error))
        {
            // Rejected inputs are kept as JSON text in the fixture.
            var rejected = DocumentNormalizer.Parse(Encoding.UTF8.GetBytes(testCase.GetProperty("inputText").GetString()!), DocumentLimits.Default);
            Assert.Null(rejected.Document);
            Assert.Contains(rejected.Problems, problem => problem.Message.StartsWith(error.GetString()!, StringComparison.Ordinal));
            return;
        }

        var result = DocumentNormalizer.Normalize(testCase.GetProperty("input"), DocumentLimits.Default);
        Assert.Empty(result.Problems);
        var text = CanonicalJson.Format(result.Document!);
        Assert.Equal(testCase.GetProperty("text").GetString(), text);

        // Canonical text is a fixed point.
        var again = DocumentNormalizer.Parse(Encoding.UTF8.GetBytes(text), DocumentLimits.Default);
        Assert.Equal(text, CanonicalJson.Format(again.Document!));
    }

    [Theory]
    [MemberData(nameof(BinaryVectors))]
    public void CanonicalMessagePackMatchesTheSharedVector(string name)
    {
        var vector = FindByName(BinaryFixture.RootElement.GetProperty("vectors"), name);
        var result = DocumentNormalizer.Normalize(vector.GetProperty("document"), DocumentLimits.Default);
        Assert.Empty(result.Problems);
        var bytes = CanonicalMessagePack.Encode(result.Document!);
        Assert.Equal(vector.GetProperty("hex").GetString(), Convert.ToHexStringLower(bytes));
        Assert.Equal("sha256-" + vector.GetProperty("sha256").GetString(), CanonicalMessagePack.ContentHash(result.Document!));
    }

    [Theory]
    [InlineData(0.1, "0.1")]
    [InlineData(1e-7, "1e-7")]
    [InlineData(1e-6, "0.000001")]
    [InlineData(1e21, "1e+21")]
    [InlineData(1e20, "100000000000000000000")]
    [InlineData(1.5e300, "1.5e+300")]
    [InlineData(-2.5e-8, "-2.5e-8")]
    [InlineData(123.456, "123.456")]
    [InlineData(-0.0, "0")]
    [InlineData(9007199254740991, "9007199254740991")]
    public void NumbersUseJavaScriptText(double value, string expected) =>
        Assert.Equal(expected, JavaScriptNumberFormat.Format(value));

    [Fact]
    public void KeyOrderPutsHeadKeysFirstAndOverridesLast()
    {
        string[] keys = ["zeta", "$overrides", "id", "formatVersion", "$add", "type", "$prefab", "Alpha", "alpha", "$schema", "ｚ", "\U0001F600", ""];
        Array.Sort(keys, CanonicalJson.CompareKeys);
        Assert.Equal(
            ["$schema", "type", "formatVersion", "id", "$prefab", "$add", "", "Alpha", "alpha", "zeta", "\U0001F600", "ｚ", "$overrides"],
            keys);
    }

    private static JsonElement FindByName(JsonElement array, string name) =>
        array.EnumerateArray().Single(item => item.GetProperty("name").GetString() == name);
}
