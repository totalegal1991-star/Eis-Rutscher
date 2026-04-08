/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, RotateCcw, Users, Play, ChevronRight, Info, Trash2, X, Check, Download, Share2 } from 'lucide-react';
import confetti from 'canvas-confetti';

// --- Types ---

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

type Player = {
  id: number;
  name: string;
  scores: number[];
  totalScore: number;
};

type HighScoreEntry = {
  name: string;
  score: number;
  date: string;
};

type GameState = 'setup' | 'playing' | 'round_end' | 'game_over';

type Vector = { x: number; y: number };

type IceCube = {
  pos: Vector;
  vel: Vector;
  isActive: boolean;
  isSettled: boolean;
};

// --- Constants ---

const FRICTION = 0.97;
const MIN_VELOCITY = 0.2;
const TARGET_RADIUS = 150;
const RINGS = [
  { radius: 150, points: 10, color: '#ffffff' },
  { radius: 120, points: 25, color: '#ff3b30' },
  { radius: 90, points: 50, color: '#ffffff' },
  { radius: 60, points: 75, color: '#ff3b30' },
  { radius: 30, points: 100, color: '#ffcc00' },
];

export default function App() {
  // Game State
  const [gameState, setGameState] = useState<GameState>('setup');
  const [setupStep, setSetupStep] = useState<'count' | 'names'>('count');
  const [numPlayers, setNumPlayers] = useState(1);
  const [playerNames, setPlayerNames] = useState<string[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [currentPlayerIndex, setCurrentPlayerIndex] = useState(0);
  const [currentThrow, setCurrentThrow] = useState(0);
  const [highScores, setHighScores] = useState<HighScoreEntry[]>([]);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [showInstallHint, setShowInstallHint] = useState(false);
  const [isOfflineReady, setIsOfflineReady] = useState(false);
  const [showOfflineBadge, setShowOfflineBadge] = useState(false);
  
  // Physics State
  const [cube, setCube] = useState<IceCube | null>(null);
  const cubeRef = useRef<IceCube | null>(null);
  const [swipeStart, setSwipeStart] = useState<Vector | null>(null);
  const [isSwiping, setIsSwiping] = useState(false);
  
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // --- Persistence ---

  useEffect(() => {
    const savedHighScores = localStorage.getItem('eis_schlittern_highscores');
    if (savedHighScores) {
      try {
        setHighScores(JSON.parse(savedHighScores));
      } catch (e) {
        console.error('Failed to load highscores', e);
      }
    }

    const savedNames = localStorage.getItem('eis_schlittern_playernames');
    const savedNum = localStorage.getItem('eis_schlittern_numplayers');
    
    if (savedNum) {
      const n = parseInt(savedNum, 10);
      setNumPlayers(n);
      
      if (savedNames) {
        try {
          const names = JSON.parse(savedNames);
          const adjustedNames = Array.from({ length: n }, (_, i) => names[i] || '');
          setPlayerNames(adjustedNames);
        } catch (e) {
          console.error('Failed to load player names', e);
          setPlayerNames(Array.from({ length: n }, () => ''));
        }
      } else {
        setPlayerNames(Array.from({ length: n }, () => ''));
      }
    }

    // PWA Install Prompt
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    // Check if iOS
    const isIOSDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    setIsIOS(isIOSDevice);

    // Check if Android
    const isAndroidDevice = /Android/.test(navigator.userAgent);
    setIsAndroid(isAndroidDevice);

    // Check if offline ready
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(() => {
        setIsOfflineReady(true);
        setShowOfflineBadge(true);
        // Hide badge after 5 seconds
        setTimeout(() => setShowOfflineBadge(false), 5000);
      });

      // Listen for updates to the service worker
      const handleControllerChange = () => {
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

      return () => {
        window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      };
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  const handleShare = async () => {
    const shareData = {
      title: 'Eisstockschießen',
      text: 'Lust auf eine Runde Eisstockschießen? Spiel mit mir!',
      url: window.location.href,
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(window.location.href);
        alert('Link wurde in die Zwischenablage kopiert!');
      }
    } catch (err) {
      console.error('Fehler beim Teilen:', err);
    }
  };

  useEffect(() => {
    if (playerNames.length > 0) {
      localStorage.setItem('eis_schlittern_playernames', JSON.stringify(playerNames));
    }
  }, [playerNames]);

  useEffect(() => {
    localStorage.setItem('eis_schlittern_numplayers', numPlayers.toString());
  }, [numPlayers]);

  const saveHighScore = (newScores: HighScoreEntry[]) => {
    const sorted = [...newScores].sort((a, b) => b.score - a.score).slice(0, 10);
    setHighScores(sorted);
    localStorage.setItem('eis_schlittern_highscores', JSON.stringify(sorted));
  };

  const clearHighScores = () => {
    setHighScores([]);
    localStorage.removeItem('eis_schlittern_highscores');
    setShowClearConfirm(false);
  };

  // --- Initialization ---

  const handleNumPlayersSelect = (n: number) => {
    setNumPlayers(n);
    setPlayerNames(prev => {
      const newNames = Array.from({ length: n }, (_, i) => prev[i] || '');
      return newNames;
    });
    setSetupStep('names');
  };

  const resetCube = useCallback(() => {
    if (!containerRef.current) return;
    
    // Use window dimensions directly for the start position to be 100% safe
    // This avoids issues with container resizing during transitions
    const width = window.innerWidth;
    const height = window.innerHeight;
    
    const newCube: IceCube = {
      pos: { x: width / 2, y: height - 100 },
      vel: { x: 0, y: 0 },
      isActive: false,
      isSettled: false,
    };

    setCube(newCube);
    cubeRef.current = newCube;
  }, []);

  const initGame = () => {
    const newPlayers: Player[] = playerNames.map((name, i) => ({
      id: i,
      name: name.trim() || `Spieler ${i + 1}`,
      scores: [],
      totalScore: 0,
    }));
    setPlayers(newPlayers);
    setCurrentPlayerIndex(0);
    setCurrentThrow(0);
    
    // Clear cube immediately
    setCube(null);
    cubeRef.current = null;
    
    setGameState('playing');
    setSetupStep('count');
    
    // Use a slightly longer delay and requestAnimationFrame to ensure layout is stable
    setTimeout(() => {
      requestAnimationFrame(() => {
        resetCube();
      });
    }, 150);
  };

  // Handle window resize to keep the character at the bottom if not yet thrown
  useEffect(() => {
    const handleResize = () => {
      if (gameState === 'playing' && cube && !cube.isActive) {
        resetCube();
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [gameState, cube, resetCube]);

  useEffect(() => {
    cubeRef.current = cube;
  }, [cube]);

  // --- Game Loop ---

  const update = useCallback(() => {
    const currentCube = cubeRef.current;
    if (gameState !== 'playing' || !currentCube || !currentCube.isActive || currentCube.isSettled) {
      requestRef.current = requestAnimationFrame(update);
      return;
    }

    setCube(prev => {
      if (!prev || !prev.isActive || prev.isSettled) return prev;

      const newVel = {
        x: prev.vel.x * FRICTION,
        y: prev.vel.y * FRICTION,
      };

      const newPos = {
        x: prev.pos.x + newVel.x,
        y: prev.pos.y + newVel.y,
      };

      // Boundary checks
      let finalVel = { ...newVel };
      let finalPos = { ...newPos };

      if (containerRef.current) {
        const { width, height } = containerRef.current.getBoundingClientRect();
        if (finalPos.x < 20 || finalPos.x > width - 20) {
          finalVel.x *= -0.5;
          finalPos.x = Math.max(20, Math.min(width - 20, finalPos.x));
        }
        if (finalPos.y < 20 || finalPos.y > height - 20) {
          finalVel.y *= -0.5;
          finalPos.y = Math.max(20, Math.min(height - 20, finalPos.y));
        }
      }

      const speed = Math.sqrt(finalVel.x ** 2 + finalVel.y ** 2);
      if (speed < MIN_VELOCITY) {
        return { ...prev, pos: finalPos, vel: { x: 0, y: 0 }, isSettled: true };
      }

      return { ...prev, pos: finalPos, vel: finalVel };
    });

    requestRef.current = requestAnimationFrame(update);
  }, [gameState]);

  useEffect(() => {
    requestRef.current = requestAnimationFrame(update);
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [update]);

  // --- Scoring ---

  useEffect(() => {
    if (cube?.isSettled && gameState === 'playing') {
      calculateScore();
    }
  }, [cube?.isSettled]);

  const calculateScore = () => {
    if (!cube || !containerRef.current) return;
    
    const { width } = containerRef.current.getBoundingClientRect();
    const targetCenter = { x: width / 2, y: 150 };
    
    const dist = Math.sqrt(
      (cube.pos.x - targetCenter.x) ** 2 + (cube.pos.y - targetCenter.y) ** 2
    );

    let points = 0;
    for (const ring of [...RINGS].reverse()) {
      if (dist <= ring.radius) {
        points = ring.points;
        break;
      }
    }

    const updatedPlayers = [...players];
    updatedPlayers[currentPlayerIndex].scores.push(points);
    updatedPlayers[currentPlayerIndex].totalScore += points;
    setPlayers(updatedPlayers);

    setTimeout(() => {
      handleNextTurn();
    }, 1500);
  };

  const handleNextTurn = () => {
    // If there are more players in the current round
    if (currentPlayerIndex < numPlayers - 1) {
      setCurrentPlayerIndex(prev => prev + 1);
      resetCube();
    } else {
      // End of a round (all players have thrown once)
      if (currentThrow < 2) {
        setCurrentPlayerIndex(0);
        setCurrentThrow(prev => prev + 1);
        resetCube();
      } else {
        // All rounds finished
        setGameState('game_over');
        
        // Update Highscores
        const newEntries: HighScoreEntry[] = players.map(p => ({
          name: p.name,
          score: p.totalScore,
          date: new Date().toLocaleDateString()
        }));
        saveHighScore([...highScores, ...newEntries]);

        confetti({
          particleCount: 150,
          spread: 70,
          origin: { y: 0.6 }
        });
      }
    }
  };

  // --- Interaction ---

  const handleTouchStart = (e: React.TouchEvent | React.MouseEvent) => {
    if (gameState !== 'playing' || (cube && cube.isActive)) return;
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    setSwipeStart({ x: clientX, y: clientY });
    setIsSwiping(true);
  };

  const handleTouchEnd = (e: React.TouchEvent | React.MouseEvent) => {
    if (!isSwiping || !swipeStart || !cube) return;
    
    const clientX = 'changedTouches' in e ? e.changedTouches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = 'changedTouches' in e ? e.changedTouches[0].clientY : (e as React.MouseEvent).clientY;
    
    const dx = clientX - swipeStart.x;
    const dy = clientY - swipeStart.y;
    
    // Only allow upward swipes
    if (dy < -20) {
      setCube({
        ...cube,
        isActive: true,
        vel: { x: dx * 0.15, y: dy * 0.15 },
      });
    }
    
    setIsSwiping(false);
    setSwipeStart(null);
  };

  // --- Rendering ---

  const drawTarget = (ctx: CanvasRenderingContext2D, width: number) => {
    const centerX = width / 2;
    const centerY = 150;

    // Draw rings
    RINGS.forEach(ring => {
      ctx.beginPath();
      ctx.arc(centerX, centerY, ring.radius, 0, Math.PI * 2);
      ctx.fillStyle = ring.color;
      ctx.fill();
      ctx.strokeStyle = '#333';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // Draw target lines
    ctx.beginPath();
    ctx.moveTo(centerX - TARGET_RADIUS, centerY);
    ctx.lineTo(centerX + TARGET_RADIUS, centerY);
    ctx.moveTo(centerX, centerY - TARGET_RADIUS);
    ctx.lineTo(centerX, centerY + TARGET_RADIUS);
    ctx.strokeStyle = 'rgba(0,0,0,0.1)';
    ctx.stroke();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;

    const render = () => {
      if (!containerRef.current || !canvasRef.current) return;
      
      const rect = containerRef.current.getBoundingClientRect();
      // Use window dimensions as a stable source for full-screen games
      const width = Math.max(rect.width, window.innerWidth);
      const height = Math.max(rect.height, window.innerHeight);

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      ctx.clearRect(0, 0, width, height);

      // Background (Ice)
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, '#e0f7fa');
      gradient.addColorStop(1, '#b2ebf2');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);

      // Target
      drawTarget(ctx, width);

      // Start Line
      ctx.beginPath();
      ctx.moveTo(0, height - 150);
      ctx.lineTo(width, height - 150);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.setLineDash([10, 10]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Sliding Person
      const currentCube = cubeRef.current;
      if (currentCube && gameState === 'playing') {
        ctx.save();
        ctx.translate(currentCube.pos.x, currentCube.pos.y);
        
        // Shadow
        ctx.beginPath();
        ctx.ellipse(0, 15, 25, 12, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.1)';
        ctx.fill();

        // Person Body (Simple Stylized Shape)
        // Head
        ctx.beginPath();
        ctx.arc(0, -25, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#ffccaa'; // Skin tone
        ctx.fill();
        ctx.strokeStyle = '#333';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Body (Winter jacket)
        ctx.beginPath();
        // Manual rounded rect for better compatibility
        const x = -15, y = -15, w = 30, h = 30, r = 10;
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
        
        ctx.fillStyle = currentPlayerIndex % 2 === 0 ? '#ff3b30' : '#007aff';
        ctx.fill();
        ctx.stroke();

        // Arms
        ctx.beginPath();
        ctx.moveTo(-15, -5);
        ctx.lineTo(-25, 5);
        ctx.moveTo(15, -5);
        ctx.lineTo(25, 5);
        ctx.strokeStyle = '#333';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Legs (Sliding)
        ctx.beginPath();
        ctx.moveTo(-10, 15);
        ctx.lineTo(-15, 25);
        ctx.moveTo(10, 15);
        ctx.lineTo(15, 25);
        ctx.stroke();

        ctx.restore();
      }

      animationFrameId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animationFrameId);
  }, [currentPlayerIndex, gameState]);

  return (
    <div 
      ref={containerRef}
      className="relative w-full h-screen overflow-hidden bg-slate-900 font-sans select-none touch-none"
      onMouseDown={handleTouchStart}
      onMouseUp={handleTouchEnd}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <canvas ref={canvasRef} className="absolute inset-0" />

      {/* UI Overlay */}
      <div className="absolute inset-0 pointer-events-none flex flex-col p-6">
        {/* Header - Empty or removed */}
        <div className="flex justify-between items-start">
        </div>

        {/* Swipe Hint */}
        {gameState === 'playing' && !cube?.isActive && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-auto mb-48 mx-auto text-center"
          >
            <div className="bg-cyan-500/20 text-cyan-200 px-4 py-2 rounded-full border border-cyan-500/30 text-sm font-medium backdrop-blur-sm">
              Wische nach oben zum Rutschen!
            </div>
          </motion.div>
        )}

        {/* Footer - Player Info and Score */}
        {gameState === 'playing' && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-auto flex justify-between items-end gap-4"
          >
            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/20 flex-1">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-slate-900" />
                <span className="text-slate-900 text-sm font-medium">
                  {players[currentPlayerIndex]?.name}
                </span>
                <span className="text-slate-900/40 mx-1">|</span>
                <span className="text-slate-900 text-sm">
                  Wurf {currentThrow + 1}/3
                </span>
              </div>
            </div>

            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/20 text-right min-w-[100px]">
              <div className="text-slate-900/60 text-xs uppercase tracking-widest font-bold">Punkte</div>
              <div className="text-slate-900 text-2xl font-mono font-bold">
                {players[currentPlayerIndex]?.totalScore}
              </div>
            </div>
          </motion.div>
        )}
      </div>

      {/* Modals */}
      <AnimatePresence>
        {gameState === 'setup' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xl p-6"
          >
            <div className="max-w-md w-full bg-white rounded-[2rem] p-8 shadow-2xl pointer-events-auto max-h-[90vh] overflow-y-auto">
              {setupStep === 'count' ? (
                <>
                  <div className="flex items-center gap-3 mb-6">
                    <div className="w-12 h-12 bg-cyan-100 rounded-2xl flex items-center justify-center text-cyan-600">
                      <Play size={24} fill="currentColor" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold text-slate-900">Neues Spiel</h2>
                      <div className="flex items-center gap-2">
                        <p className="text-slate-500 text-sm">Wähle die Anzahl der Spieler</p>
                        {showOfflineBadge && (
                          <motion.span 
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            className="flex items-center gap-1 text-[10px] font-bold bg-green-100 text-green-700 px-2 py-0.5 rounded-full"
                          >
                            <Check size={10} />
                            Offline bereit
                          </motion.span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Install Button - Moved to top for visibility */}
                  <div className="mb-6">
                    {deferredPrompt ? (
                      <button
                        onClick={handleInstallClick}
                        className="w-full bg-cyan-100 text-cyan-700 h-14 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-cyan-200 transition-colors"
                      >
                        <Download size={20} />
                        App installieren (Offline)
                      </button>
                    ) : (
                      <button
                        onClick={() => setShowInstallHint(!showInstallHint)}
                        className="w-full bg-cyan-100 text-cyan-700 h-14 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-cyan-200 transition-colors"
                      >
                        <Download size={20} />
                        App installieren (Anleitung)
                      </button>
                    )}

                    <button
                      onClick={handleShare}
                      className="w-full mt-3 bg-slate-100 text-slate-700 h-14 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-slate-200 transition-colors"
                    >
                      <Share2 size={20} />
                      Spiel teilen
                    </button>

                    <p className="text-center text-slate-400 text-[10px] mt-4">
                      Das Spiel selbst benötigt keine Anmeldung.
                    </p>
                    
                    {showInstallHint && (
                      <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="mt-3 p-4 bg-cyan-50 rounded-2xl text-xs text-cyan-800 leading-relaxed border border-cyan-100"
                      >
                        {isIOS ? (
                          <>
                            <p className="font-bold mb-1">So installierst du die App auf iOS:</p>
                            <ol className="list-decimal list-inside space-y-1">
                              <li>Tippe unten auf das <strong>Teilen-Symbol</strong> (Quadrat mit Pfeil).</li>
                              <li>Scrolle nach unten und wähle <strong>"Zum Home-Bildschirm"</strong>.</li>
                              <li>Tippe oben rechts auf <strong>"Hinzufügen"</strong>.</li>
                            </ol>
                          </>
                        ) : isAndroid ? (
                          <>
                            <p className="font-bold mb-1">So installierst du die App auf Android (Firefox/Chrome):</p>
                            <ol className="list-decimal list-inside space-y-1">
                              <li>Tippe auf die <strong>drei Punkte (Menü)</strong> – diese sind bei Firefox oft oben oder unten rechts in der Adressleiste.</li>
                              <li>Wähle den Punkt <strong>"Installieren"</strong> oder <strong>"Zum Startbildschirm hinzufügen"</strong>.</li>
                              <li>Bestätige die Abfrage auf deinem Bildschirm.</li>
                            </ol>
                          </>
                        ) : (
                          <>
                            <p className="font-bold mb-1">So installierst du die App:</p>
                            <p>Suche im Menü deines Browsers nach der Option <strong>"Installieren"</strong> oder <strong>"Zum Startbildschirm hinzufügen"</strong>, um das Spiel offline zu nutzen.</p>
                          </>
                        )}
                      </motion.div>
                    )}
                  </div>

                  <div className="grid grid-cols-5 gap-2 mb-8">
                    {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => (
                      <button
                        key={n}
                        onClick={() => handleNumPlayersSelect(n)}
                        className={`h-12 rounded-xl text-lg font-bold transition-all ${
                          numPlayers === n 
                            ? 'bg-cyan-500 text-white shadow-lg shadow-cyan-500/30' 
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-3 mb-6">
                    <button 
                      onClick={() => setSetupStep('count')}
                      className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors"
                    >
                      <ChevronRight size={20} className="rotate-180" />
                    </button>
                    <div>
                      <h2 className="text-2xl font-bold text-slate-900">Spielernamen</h2>
                      <p className="text-slate-500 text-sm">Wer spielt mit?</p>
                    </div>
                  </div>

                  <div className="space-y-3 mb-8">
                    {playerNames.map((name, i) => (
                      <div key={i} className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                          #{i + 1}
                        </span>
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => {
                            const newNames = [...playerNames];
                            newNames[i] = e.target.value;
                            setPlayerNames(newNames);
                          }}
                          placeholder={`Spieler ${i + 1}`}
                          className="w-full bg-slate-50 border-2 border-transparent focus:border-cyan-500 focus:bg-white rounded-2xl h-14 pl-12 pr-4 text-slate-900 font-bold outline-none transition-all"
                        />
                      </div>
                    ))}
                  </div>

                  <button
                    onClick={initGame}
                    className="w-full bg-slate-900 text-white h-16 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors group"
                  >
                    Spiel starten
                    <ChevronRight size={20} className="group-hover:translate-x-1 transition-transform" />
                  </button>
                </>
              )}

              <div className="mt-8 p-4 bg-slate-50 rounded-2xl flex gap-3">
                <Info size={20} className="text-slate-400 shrink-0" />
                <p className="text-xs text-slate-500 leading-relaxed">
                  Schlittere die Person so nah wie möglich an das Zentrum der Zielscheibe. 
                  Jeder Spieler hat 3 Versuche. Der Spieler mit den meisten Punkten gewinnt!
                </p>
              </div>

              {highScores.length > 0 && (
                <div className="mt-8">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider">Beste Ergebnisse</h3>
                    {showClearConfirm ? (
                      <div className="flex items-center gap-2">
                        <button 
                          onClick={clearHighScores}
                          className="w-8 h-8 bg-red-100 text-red-600 rounded-lg flex items-center justify-center hover:bg-red-200 transition-colors"
                        >
                          <Check size={16} />
                        </button>
                        <button 
                          onClick={() => setShowClearConfirm(false)}
                          className="w-8 h-8 bg-slate-100 text-slate-600 rounded-lg flex items-center justify-center hover:bg-slate-200 transition-colors"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ) : (
                      <button 
                        onClick={() => setShowClearConfirm(true)}
                        className="text-slate-400 hover:text-red-500 transition-colors p-1"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {highScores.map((hs, i) => (
                      <div key={i} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl">
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-bold text-slate-400">#{i + 1}</span>
                          <span className="text-sm font-bold text-slate-900">{hs.name}</span>
                        </div>
                        <span className="text-sm font-mono font-bold text-slate-900">{hs.score}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {gameState === 'game_over' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-xl p-6"
          >
            <div className="max-w-md w-full bg-white rounded-[2rem] p-8 shadow-2xl pointer-events-auto max-h-[90vh] overflow-y-auto">
              <div className="text-center mb-8">
                <div className="w-20 h-20 bg-yellow-100 rounded-3xl flex items-center justify-center text-yellow-600 mx-auto mb-4">
                  <Trophy size={40} />
                </div>
                <h2 className="text-3xl font-bold text-slate-900">Endergebnis</h2>
              </div>

              <div className="space-y-3 mb-8">
                {[...players].sort((a, b) => b.totalScore - a.totalScore).map((p, idx) => (
                  <div 
                    key={p.id}
                    className={`flex items-center justify-between p-4 rounded-2xl ${
                      idx === 0 ? 'bg-cyan-50 border-2 border-cyan-200' : 'bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-slate-400 font-mono font-bold w-6">#{idx + 1}</span>
                      <span className="font-bold text-slate-900">{p.name}</span>
                    </div>
                    <span className="text-xl font-mono font-bold text-slate-900">{p.totalScore}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-3 mb-8">
                <button
                  onClick={() => setGameState('setup')}
                  className="w-full bg-cyan-500 text-white h-16 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-cyan-600 transition-colors shadow-lg shadow-cyan-500/30"
                >
                  <RotateCcw size={20} />
                  Nochmal spielen
                </button>

                <button
                  onClick={handleShare}
                  className="w-full bg-slate-100 text-slate-700 h-16 rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-slate-200 transition-colors"
                >
                  <Share2 size={20} />
                  Ergebnis teilen
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
