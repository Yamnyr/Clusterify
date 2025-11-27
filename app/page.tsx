"use client";
import { useSession, signIn, signOut } from "next-auth/react";
import { useState, useEffect } from "react";
import axios from "axios";
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer } from 'recharts';

export default function Home() {
  const { data: session } = useSession();
  const [playlists, setPlaylists] = useState([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [clusters, setClusters] = useState([]);
  const [scatter, setScatter] = useState([]);
  const [elbow, setElbow] = useState([]);
  const [userK, setUserK] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (session) fetchPlaylists(session.accessToken);
  }, [session]);

  const fetchPlaylists = async (token) => {
    const res = await axios.get("https://api.spotify.com/v1/me/playlists", {
      headers: { Authorization: `Bearer ${token}` }
    });
    setPlaylists(res.data.items);
  };

  const handleAnalyze = async () => {
    if (!selectedPlaylist) return;
    setLoading(true);
    try {
      const res = await axios.post("/api/cluster", {
        playlistId: selectedPlaylist,
        k: userK ? Number(userK) : null
      });
      setClusters(res.data.clusters);
      setElbow(res.data.elbow);
      setScatter(res.data.scatter);
    } catch (e) {
      alert("Erreur lors de l'analyse");
    }
    setLoading(false);
  };

  if (!session) return <button onClick={() => signIn("spotify")} className="p-4 bg-green-500 rounded text-white m-10">Se connecter avec Spotify</button>;

  return (
      <div className="p-8 max-w-6xl mx-auto">
        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold">Clusterify 🎵</h1>
          <button onClick={() => signOut()} className="text-sm text-gray-500">Déconnexion</button>
        </div>

        <div className="mb-4">
          <label className="font-semibold mr-2">Nombre de groupes (K) :</label>
          <select onChange={(e) => setUserK(e.target.value)} className="p-2 border rounded">
            <option value="">Méthode du Coude</option>
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="4">4</option>
            <option value="5">5</option>
            <option value="6">6</option>
          </select>
        </div>

        <div className="mb-8">
          <label className="block mb-2 font-semibold">Choisis une playlist :</label>
          <select onChange={(e) => setSelectedPlaylist(e.target.value)} className="p-2 border rounded w-full max-w-md">
            <option value="">-- Sélectionner --</option>
            {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button
              onClick={handleAnalyze}
              disabled={loading || !selectedPlaylist}
              className="ml-4 px-6 py-2 bg-blue-600 text-white rounded disabled:opacity-50"
          >
            {loading ? "Analyse en cours..." : "Générer les Groupes"}
          </button>
        </div>

        {elbow && elbow.length > 0 && (
            <div className="p-4 bg-white rounded shadow mb-6">
              <h2 className="font-bold mb-4">Méthode du Coude (SSE / K)</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart cx="50%" cy="50%" outerRadius="80%" data={elbow}>
                    <PolarGrid />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>
        )}

        {scatter.length > 0 && (
            <div className="mb-6 p-4 bg-white rounded shadow">
              <h2 className="font-bold mb-2">Scatter PCA 2D des clusters</h2>
              <div className="h-64 w-full overflow-auto">
                <svg width="100%" height="100%">
                  {scatter.map((pt, idx) => (
                      <circle key={idx} cx={`${pt.x*100 + 200}`} cy={`${pt.y*100 + 100}`} r="5"
                              fill={['#8884d8','#82ca9d','#ffc658','#ff7300','#00c49f','#ff0000'][pt.cluster % 6]} />
                  ))}
                </svg>
              </div>
            </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {clusters.map((cluster, idx) => {
            const avgFeatures = cluster.reduce((acc, curr) => ({
              danceability: acc.danceability + curr.danceability,
              energy: acc.energy + curr.energy,
              acousticness: acc.acousticness + curr.acousticness,
              valence: acc.valence + curr.valence,
            }), { danceability: 0, energy: 0, acousticness: 0, valence: 0 });
            const count = cluster.length;
            const dataChart = [
              { subject: 'Dance', A: avgFeatures.danceability / count, fullMark: 1 },
              { subject: 'Energy', A: avgFeatures.energy / count, fullMark: 1 },
              { subject: 'Acoustic', A: avgFeatures.acousticness / count, fullMark: 1 },
              { subject: 'Valence', A: avgFeatures.valence / count, fullMark: 1 },
            ];

            return (
                <div key={idx} className="border rounded-lg p-4 shadow-lg bg-white">
                  <h3 className="font-bold text-xl mb-2">Groupe {idx + 1} ({count} sons)</h3>

                  <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart cx="50%" cy="50%" outerRadius="80%" data={dataChart}>
                        <PolarGrid />
                        <PolarAngleAxis dataKey="subject" />
                        <PolarRadiusAxis angle={30} domain={[0, 1]} />
                        <Radar name="Cluster" dataKey="A" stroke="#8884d8" fill="#8884d8" fillOpacity={0.6} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>

                  <ul className="mt-4 max-h-40 overflow-y-auto text-sm text-gray-600 mb-4">
                    {cluster.map((track, i) => <li key={i} className="truncate">Track ID: {track.id}</li>)}
                  </ul>

                  <button onClick={() => alert(`Création playlist Cluster ${idx+1}`)}
                          className="w-full py-2 bg-green-500 text-white rounded hover:bg-green-600">
                    Sauvegarder sur Spotify
                  </button>
                </div>
            )
          })}
        </div>
      </div>
  );
}
