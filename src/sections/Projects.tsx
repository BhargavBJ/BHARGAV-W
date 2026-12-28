import { GITHUB_USER, type Repo } from "@/hooks/use-repos";

interface Props {
  repos: Repo[] | null;
  failed: boolean;
  retry: () => void;
}

const Projects = ({ repos, failed, retry }: Props) => {
  if (!repos) {
    return failed ? (
      <div className="prose">
        <p className="lead">GitHub isn't answering right now.</p>
        <div className="actions">
          <button type="button" className="btn main" onClick={retry}>Try again</button>
          <a className="btn" href={`https://github.com/${GITHUB_USER}`} target="_blank" rel="noopener noreferrer">Open my GitHub</a>
        </div>
      </div>
    ) : <p className="muted" role="status">Fetching projects from GitHub…</p>;
  }

  return (
    <ul className="credits">
      {repos.map((repo) => (
        <li key={repo.id}>
          <div className="role">
            <span>{repo.language}</span>
            <span className="muted">{repo.updated}</span>
          </div>
          <div className="credit">
            <h3><a href={repo.url} target="_blank" rel="noopener noreferrer">{repo.title}</a></h3>
            {repo.description && <p>{repo.description}</p>}
            {(repo.live || repo.stars > 0) && (
              <p className="meta">
                {repo.live && <a href={repo.live} target="_blank" rel="noopener noreferrer">See it live</a>}
                {repo.stars > 0 && <span className="muted">{repo.stars} {repo.stars === 1 ? "star" : "stars"}</span>}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
};

export default Projects;
