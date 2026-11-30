var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine();
var app = builder.Build();
app.MapToyArtEngine();
app.Run();
