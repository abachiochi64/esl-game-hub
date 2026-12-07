import { Link } from 'react-router-dom'

const coverIcons = {
  'sentence-scramble': '🔤',
  'word-arena': '⚔️',
  'deep-sea-drone': '🌊',
}

export default function GameCard({ slug, title, level, skill, description }) {
  return (
    <article className="game-card" data-game={slug}>
      <div className="game-card__cover" aria-hidden="true">
        <span>{coverIcons[slug]}</span>
      </div>

      <div className="game-card__body">
        <h3>{title}</h3>
        <p className="game-card__meta">{level} · {skill}</p>
        <p className="game-card__description">{description}</p>

        <Link className="game-card__play" to={`/games/${slug}`}>
          Play <span className="sr-only">{title}</span>
          <span aria-hidden="true"> →</span>
        </Link>
      </div>
    </article>
  )
}