using System.Text.Json.Serialization;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// The <c>application/problem+json</c> body of every error response (M06 contract §4.4).
/// </summary>
/// <param name="Type">Docs URL of the code, e.g. <c>https://github.com/ShyRed/ToyArtEngine/blob/main/docs/errors.md#tae8603</c>.</param>
/// <param name="Title">Short title of the code, e.g. <c>"Weak password"</c>.</param>
/// <param name="Status">The HTTP status code.</param>
/// <param name="Code">The stable TAE code, e.g. <c>"TAE8603"</c>.</param>
/// <param name="Detail">The what/Why/Fix text of the matching ToyArtException (never secrets).</param>
/// <param name="Problems">Validation problems; present for validation errors only.</param>
/// <param name="RetryAfterSeconds">Seconds until a retry may succeed; present on 429 answers only.</param>
public sealed record ToyArtProblem(
    string Type,
    string Title,
    int Status,
    string Code,
    string Detail,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<ToyArtProblemItem>? Problems = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? RetryAfterSeconds = null);

/// <summary>One validation problem of a <see cref="ToyArtProblem"/>.</summary>
/// <param name="Path">The offending field, e.g. <c>"password"</c>.</param>
/// <param name="Message">What is wrong with it, e.g. <c>"must have at least 10 characters"</c>.</param>
public sealed record ToyArtProblemItem(string Path, string Message);
