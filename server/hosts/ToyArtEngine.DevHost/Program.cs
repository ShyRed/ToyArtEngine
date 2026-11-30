var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine().UseEmbeddedClient(typeof(Program).Assembly);
var app = builder.Build();
app.MapToyArtEngine();
app.Run();

/// <summary>Entry point; public and partial so integration tests can use WebApplicationFactory.</summary>
public partial class Program;
