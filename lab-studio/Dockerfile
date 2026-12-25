# Copilot Lab Studio — single-user container.
#
# Build from the repository root:
#          docker build -f lab-studio/Dockerfile -t lab-studio .
# Run:     docker run --rm -p 5180:5180 -e LAB_STUDIO_MODE=local -e COPILOT_GITHUB_TOKEN=<fine-grained PAT with "Copilot Requests"> lab-studio
#   or, reusing a machine's existing `copilot login` state:
#          docker run --rm -p 5180:5180 -e LAB_STUDIO_MODE=local -v ~/.copilot:/root/.copilot lab-studio
#
# One container = one learner (the studio is a single-user app).

FROM node:22-bookworm-slim

# git: the sandbox workspace is its own git repository; bash: hook scripts.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git bash ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/lab-studio

COPY lab-studio/package.json lab-studio/package-lock.json /app/lab-studio/
COPY lab-studio/server/package.json /app/lab-studio/server/package.json
COPY lab-studio/client/package.json /app/lab-studio/client/package.json
RUN npm ci --include=dev

COPY lab-studio/ /app/lab-studio/
RUN npm run build

COPY labs/fixtures/lab27/ /app/labs/fixtures/lab27/
COPY .github/agents/ /app/.github/agents/
COPY .github/skills/ /app/.github/skills/
COPY docs/_meta/registry.yaml /app/docs/_meta/registry.yaml
COPY dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs /app/dotnet/ContosoUniversity.Web/Controllers/
COPY dotnet/ContosoUniversity.Tests/Controllers/StudentsControllerTests.cs /app/dotnet/ContosoUniversity.Tests/Controllers/
COPY dotnet/ContosoUniversity.Core/Models/Department.cs /app/dotnet/ContosoUniversity.Core/Models/
COPY dotnet/ContosoUniversity.Core/Models/Student.cs /app/dotnet/ContosoUniversity.Core/Models/
COPY dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs /app/dotnet/ContosoUniversity.Core/Interfaces/
COPY dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj /app/dotnet/ContosoUniversity.Core/
COPY dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs /app/dotnet/ContosoUniversity.Infrastructure/Data/

ENV LAB_STUDIO_HOST=0.0.0.0
ENV LAB_STUDIO_MODE=hosted
EXPOSE 5180

CMD ["npm", "run", "start", "-w", "server"]
