using System.Text.Json;
using System.Text.Json.Serialization;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Health;
using ToyArtEngine.Server.Projects;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// Source-generated System.Text.Json metadata for every type the server reads or writes as JSON
/// (camelCase, web defaults). Add new HTTP DTOs here so serialization stays Native AOT and trimming safe.
/// </summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web)]
[JsonSerializable(typeof(ToyArtProblem))]
[JsonSerializable(typeof(HealthResponse))]
[JsonSerializable(typeof(ReadinessResponse))]
[JsonSerializable(typeof(SessionResponse))]
[JsonSerializable(typeof(AccountDto))]
[JsonSerializable(typeof(GuestRequest))]
[JsonSerializable(typeof(RegisterRequest))]
[JsonSerializable(typeof(PasswordLoginRequest))]
[JsonSerializable(typeof(UpdateAccountRequest))]
[JsonSerializable(typeof(SetRolesRequest))]
[JsonSerializable(typeof(SetMemberRequest))]
[JsonSerializable(typeof(DocumentListResponse))]
[JsonSerializable(typeof(SaveDocumentResponse))]
[JsonSerializable(typeof(DocumentHistoryResponse))]
[JsonSerializable(typeof(AssetDto))]
[JsonSerializable(typeof(AssetListResponse))]
[JsonSerializable(typeof(JsonElement))]
internal sealed partial class ToyArtJsonContext : JsonSerializerContext;
