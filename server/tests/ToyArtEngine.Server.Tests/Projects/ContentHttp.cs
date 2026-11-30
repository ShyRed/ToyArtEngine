using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>Request and answer helpers shared by the document and Asset route tests.</summary>
internal static class ContentHttp
{
    /// <summary>The documents route of the test Project.</summary>
    public const string DocumentsRoute = "/api/projects/test/documents";

    /// <summary>The Assets route of the test Project.</summary>
    public const string AssetsRoute = "/api/projects/test/assets";

    /// <summary>A fresh, valid id with the given prefix, e.g. <c>level.t-1a2b3c4d5e6f</c>.</summary>
    public static string NewId(string prefix) => prefix + ".t-" + Guid.NewGuid().ToString("N")[..12];

    /// <summary>A small Level body (not canonical: keys out of order, compact).</summary>
    public static string LevelBody(string id, int value) =>
        "{\"value\":" + value + ",\"id\":\"" + id + "\",\"formatVersion\":2,\"type\":\"level\"}";

    /// <summary><c>PUT</c> a document with optional preconditions.</summary>
    public static async Task<HttpResponseMessage> PutDocumentAsync(
        HttpClient client, string id, string body, string? ifMatch = null, bool create = false)
    {
        using var request = new HttpRequestMessage(HttpMethod.Put, DocumentsRoute + "/" + id)
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json"),
        };
        if (ifMatch is not null)
        {
            request.Headers.IfMatch.Add(new EntityTagHeaderValue("\"" + ifMatch + "\""));
        }

        if (create)
        {
            request.Headers.IfNoneMatch.Add(EntityTagHeaderValue.Any);
        }

        return await client.SendAsync(request, TestContext.Current.CancellationToken);
    }

    /// <summary><c>DELETE</c> a document with an optional <c>If-Match</c>.</summary>
    public static async Task<HttpResponseMessage> DeleteDocumentAsync(HttpClient client, string id, string? ifMatch)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, DocumentsRoute + "/" + id);
        if (ifMatch is not null)
        {
            request.Headers.IfMatch.Add(new EntityTagHeaderValue("\"" + ifMatch + "\""));
        }

        return await client.SendAsync(request, TestContext.Current.CancellationToken);
    }

    /// <summary>Creates a document and returns its Revision.</summary>
    public static async Task<string> CreateAsync(HttpClient client, string id, int value)
    {
        using var response = await PutDocumentAsync(client, id, LevelBody(id, value), create: true);
        Assert.Equal(201, (int)response.StatusCode);
        return (await JsonAsync(response)).GetProperty("revision").GetString()!;
    }

    /// <summary>The answer body as JSON.</summary>
    public static async Task<JsonElement> JsonAsync(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        using var json = JsonDocument.Parse(text);
        return json.RootElement.Clone();
    }

    /// <summary>Asserts a problem answer with this status and code; returns its body.</summary>
    public static async Task<JsonElement> AssertProblemAsync(HttpResponseMessage response, int status, string code)
    {
        var body = await JsonAsync(response);
        Assert.Equal(status, (int)response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(code, body.GetProperty("code").GetString());
        return body;
    }

    /// <summary>The <c>problems</c> of a problem body as <c>path: message</c> lines.</summary>
    public static IReadOnlyList<string> Problems(JsonElement problem) =>
        problem.TryGetProperty("problems", out var problems)
            ? problems.EnumerateArray().Select(item => item.GetProperty("path").GetString() + ": " + item.GetProperty("message").GetString()).ToArray()
            : [];
}
