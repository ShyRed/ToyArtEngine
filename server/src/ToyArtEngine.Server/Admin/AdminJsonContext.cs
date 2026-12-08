using System.Text.Json;
using System.Text.Json.Serialization;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// Source-generated JSON metadata of the admin API's bodies (M17 contract §7.2): camelCase, web
/// defaults, Native AOT safe. Kept apart from <c>ToyArtJsonContext</c> so the admin routes own their DTOs.
/// </summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web)]
[JsonSerializable(typeof(AdminStatusDto))]
[JsonSerializable(typeof(AdminProcessDto))]
[JsonSerializable(typeof(AdminRoomListDto))]
[JsonSerializable(typeof(AdminRoomDetailDto))]
[JsonSerializable(typeof(AdminKickRequest))]
[JsonSerializable(typeof(AdminBroadcastRequest))]
[JsonSerializable(typeof(AdminBroadcastResponse))]
[JsonSerializable(typeof(AuditPageDto))]
[JsonSerializable(typeof(JsonElement))]
internal sealed partial class AdminJsonContext : JsonSerializerContext;
