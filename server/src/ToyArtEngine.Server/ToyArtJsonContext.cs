using System.Text.Json;
using System.Text.Json.Serialization;

namespace ToyArtEngine.Server;

/// <summary>
/// Source-generated System.Text.Json metadata for every type the server writes as JSON.
/// Add new HTTP DTOs here so serialization stays Native AOT and trimming safe.
/// </summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web)]
[JsonSerializable(typeof(HealthResponse))]
internal sealed partial class ToyArtJsonContext : JsonSerializerContext;
