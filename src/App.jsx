import './App.css'
import GameCard from './GameCard.jsx'
import { Link, Route, Routes, useParams } from 'react-router-dom'

const games = [
  {
    slug: 'sentence-scramble',
    title: 'Sentence Scramble',
    level: 'A1–A2',
    skill: 'Word order',
    description: 'Put the words in the right order to build a sentence.',
    playUrl: `${import.meta.env.BASE_URL}games/sentence-scramble/index.html`,
  },
  {
    slug: 'word-arena',
    title: 'Word Arena',
    level: 'A1–A2',
    skill: 'Word order',
    description: 'Dodge enemies and defeat them in the right order to build a sentence.',
    playUrl: `${import.meta.env.BASE_URL}games/word-arena/index.html`,
  },
  {
    slug: 'deep-sea-drone',
    title: 'Deep Sea Drone',
    level: 'A1–A2',
    skill: 'Vocabulary',
    description: 'Pilot a drone through underwater caverns and collect words that match each round’s category.',
    playUrl: `${import.meta.env.BASE_URL}games/deep-sea-drone/index.html`,
  },
]

function GameLibrary() {
  return (
    <main className="library-page">
      <h1>English Arcade</h1>
      <p>Play with words, one game at a time.</p>

      <section>
        <h2>Game Library</h2>

        <div className="game-grid">
          {games.map((game) => (
            <GameCard
              key={game.slug}
              title={game.title}
              level={game.level}
              skill={game.skill}
              description={game.description}
              slug={game.slug}
            />
          ))}
        </div>
      </section>
    </main>
  )
}

function GamePage() {
  const { slug } = useParams()
  const game = games.find((game) => game.slug === slug)

  if (!game) {
    return (
      <main>
        <h1>Game not found</h1>
        <Link to="/">Back to the game library</Link>
      </main>
    )
  }

  return (
    <main className="game-page">
      <Link className="game-page__back" to="/">
        ← Back to the game library
      </Link>

      <iframe
        className="game-page__frame"
        src={game.playUrl}
        title={`Play ${game.title}`}
      />
    </main>
  )
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<GameLibrary />} />
      <Route path="/games/:slug" element={<GamePage />} />
    </Routes>
  )
}

export default App