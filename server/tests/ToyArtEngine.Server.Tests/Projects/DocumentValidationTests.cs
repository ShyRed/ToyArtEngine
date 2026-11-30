using System.Text;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Projects;
using Xunit;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>
/// §10.4 and S5: a document body is stored only after the envelope, id, normalization and limit
/// checks pass; every failure is one problem of 422 TAE8806, and a rejected body reaches no store.
/// </summary>
public sealed class DocumentValidationTests(FilesModeTestHost host) : IClassFixture<FilesModeTestHost>
{
    private const string Id = "level.valid-one";

    [Theory]
    [InlineData("not json", ": not valid JSON")]
    [InlineData("[1, 2]", ": the document is not a JSON object")]
    [InlineData("{\"formatVersion\": 1, \"id\": \"level.valid-one\"}", "type: must be a non-empty string")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 0, \"id\": \"level.valid-one\"}", "formatVersion: must be an integer of at least 1")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1.5, \"id\": \"level.valid-one\"}", "formatVersion: must be an integer of at least 1")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": \"1\", \"id\": \"level.valid-one\"}", "formatVersion: must be an integer of at least 1")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.other\"}", "id: must equal the Asset ID of the route")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1}", "id: must equal the Asset ID of the route")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.valid-one\", \"a\": {\"__proto__\": 1}}", "a.__proto__: TAE7208: the key \"__proto__\" is not a JSON value")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.valid-one\", \"prototype\": 1}", "prototype: TAE7208")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.valid-one\", \"n\": 9007199254740992}", "n: TAE7208: the unsafe integer 9007199254740992")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.valid-one\", \"n\": 1e400}", "n: TAE7208: Infinity is not a JSON value")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.valid-one\", \"s\": [\"\\ud800\"]}", "s[0]: TAE7208: a string with a lone surrogate")]
    [InlineData("{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.valid-one\", \"x.y\": {\"constructor\": 1}}", "[\"x.y\"].constructor: TAE7208")]
    public void EachRuleIsOneProblem(string body, string expected)
    {
        var result = DocumentValidation.Validate(Encoding.UTF8.GetBytes(body), Id, DocumentLimits.Default);
        Assert.Null(result.Document);
        Assert.Contains(result.Problems, problem => (problem.Path + ": " + problem.Message).StartsWith(expected, StringComparison.Ordinal));
    }

    [Fact]
    public void LimitsAreEnforced()
    {
        var limits = DocumentLimits.Default with { MaxDepth = 3, MaxKeysPerObject = 7, MaxStringLength = 20, MaxEntitiesPerDocument = 2, MaxBytes = 400 };
        var body = "{\"type\": \"level\", \"formatVersion\": 1, \"id\": \"level.valid-one\", \"deep\": {\"a\": {\"b\": {}}},"
            + " \"long\": \"abcdefghijklmnopqrstu\", \"entities\": [1, 2, 3], \"many\": [1, 2, 3, 4, 5, 6, 7, 8]}";
        var problems = DocumentValidation.Validate(Encoding.UTF8.GetBytes(body), Id, limits).Problems
            .Select(problem => problem.Path + ": " + problem.Message).ToArray();
        Assert.Contains("deep.a.b: TAE7210: limit maxDepth (3) exceeded: 4", problems);
        Assert.Contains("long: TAE7210: limit maxStringLength (20) exceeded: 21", problems);
        Assert.Contains("entities: TAE7210: limit maxEntitiesPerDocument (2) exceeded: 3", problems);
        Assert.Contains("many: TAE7210: limit maxKeysPerObject (7) exceeded: 8", problems);

        var tooLarge = DocumentValidation.Validate(new byte[401], Id, limits);
        Assert.Equal([": TAE7210: limit maxBytes (400) exceeded: 401"], tooLarge.Problems.Select(problem => problem.Path + ": " + problem.Message));
    }

    [Fact]
    public void AValidBodyBecomesCanonicalWithItsContentHash()
    {
        var body = "{\"id\": \"level.valid-one\", \"zero\": -0, \"formatVersion\": 1, \"type\": \"level\"}";
        var result = DocumentValidation.Validate(Encoding.UTF8.GetBytes(body), Id, DocumentLimits.Default);
        Assert.Empty(result.Problems);
        Assert.Equal("{\n  \"type\": \"level\",\n  \"formatVersion\": 1,\n  \"id\": \"level.valid-one\",\n  \"zero\": 0\n}\n", result.Document!.Text);
        Assert.Equal("level", result.Document.Type);
        Assert.StartsWith("sha256-", result.Document.ContentHash, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ARejectedBodyIs422WithEveryProblemAndIsNeverWritten()
    {
        using var session = await host.SignedInClientAsync();
        var id = NewId("level");
        using var response = await PutDocumentAsync(
            session.Client, id, "{\"type\": \"\", \"formatVersion\": 0, \"id\": \"level.wrong\", \"n\": 1e21}", create: true);
        var problem = await AssertProblemAsync(response, 422, "TAE8806");
        Assert.Equal(4, Problems(problem).Count);
        var name = id["level.".Length..];
        Assert.False(File.Exists(Path.Combine(host.ContentRoot, "levels", name + ".level.json")));
        using var read = await session.Client.GetAsync(new Uri(DocumentsRoute + "/" + id, UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(read, 404, "TAE8807");
    }

    [Fact]
    public async Task ABodyAboveTheByteLimitIsRejectedBeforeParsing()
    {
        using var session = await host.SignedInClientAsync();
        var id = NewId("data");
        var body = "{\"type\": \"blob\", \"formatVersion\": 1, \"id\": \"" + id + "\", \"text\": \"" + new string('x', (int)DocumentLimits.Default.MaxBytes) + "\"}";
        using var response = await PutDocumentAsync(session.Client, id, body, create: true);
        var problem = await AssertProblemAsync(response, 422, "TAE8806");
        Assert.StartsWith(": TAE7210: limit maxBytes", Assert.Single(Problems(problem)), StringComparison.Ordinal);
    }
}
