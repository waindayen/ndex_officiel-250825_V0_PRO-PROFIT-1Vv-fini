import React, { useState, useEffect } from 'react';
import { collection, query, where, getDocs, doc, updateDoc, getDoc, limit } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import BaseDashboard from '../BaseDashboard';
import { AlertCircle, Search, Trophy, ToggleLeft, ToggleRight, Wallet, RefreshCw } from 'lucide-react';
import LoadingState from '../../../components/LoadingState';
import { formatCurrency } from '../../../utils/format';

interface AgentUser {
  id: string;
  email: string;
  canConvertCommission: boolean;
  firstName?: string;
  lastName?: string;
}

interface AgentCommissionWallet {
  id: string;
  userId: string;
  balance: number;
  currency: string;
}

interface AgentMainWallet {
  id: string;
  userId: string;
  balance: number;
  currency: string;
}

export default function AgentCommissionConfig() {
  const [agentUsers, setAgentUsers] = useState<AgentUser[]>([]);
  const [commissionWallets, setCommissionWallets] = useState<Record<string, AgentCommissionWallet>>({});
  const [mainWallets, setMainWallets] = useState<Record<string, AgentMainWallet>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [updatingUser, setUpdatingUser] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Debounce pour la recherche
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 500);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Charger les agents quand le terme de recherche change
  useEffect(() => {
    if (debouncedSearchTerm.trim().length >= 2) {
      loadAgentUsers();
    } else if (hasSearched && debouncedSearchTerm.trim().length === 0) {
      // Réinitialiser si la recherche est effacée
      setAgentUsers([]);
      setCommissionWallets({});
      setMainWallets({});
      setHasSearched(false);
    }
  }, [debouncedSearchTerm]);

  const loadAgentUsers = async () => {
    try {
      setLoading(true);
      setError(null);
      setHasSearched(true);

      // Récupérer seulement les agents avec une limite
      const usersRef = collection(db, 'users');
      const q = query(
        usersRef, 
        where('role', '==', 'agentuser'),
        limit(50) // Limiter à 50 agents maximum
      );
      const querySnapshot = await getDocs(q);
      
      const users: AgentUser[] = [];

      querySnapshot.forEach((doc) => {
        const userData = doc.data();
        
        // Filtrer côté client par terme de recherche si nécessaire
        if (debouncedSearchTerm.trim()) {
          const searchLower = debouncedSearchTerm.toLowerCase();
          const matchesSearch = (
            (userData.email || '').toLowerCase().includes(searchLower) ||
            (userData.firstName || '').toLowerCase().includes(searchLower) ||
            (userData.lastName || '').toLowerCase().includes(searchLower) ||
            (userData.phoneNumber || '').includes(searchLower)
          );
          
          if (!matchesSearch) {
            return;
          }
        }
        
        users.push({
          id: doc.id,
          email: userData.email || 'Email non disponible',
          canConvertCommission: userData.canConvertCommission || false,
          firstName: userData.firstName || '',
          lastName: userData.lastName || ''
        });
      });

      // Trier par email
      users.sort((a, b) => a.email.localeCompare(b.email));
      
      setAgentUsers(users);
      
      // Charger les portefeuilles seulement pour les agents affichés (optimisation)
      if (users.length > 0) {
        await loadWalletsForUsers(users.slice(0, 20)); // Charger seulement les 20 premiers
      }
    } catch (err) {
      console.error('Error loading agent users:', err);
      setError('Erreur lors du chargement des utilisateurs agents');
    } finally {
      setLoading(false);
    }
  };

  const loadWalletsForUsers = async (users: AgentUser[]) => {
    try {
      const wallets: Record<string, AgentCommissionWallet> = {};
      const mainWalletsData: Record<string, AgentMainWallet> = {};
      
      // Charger les portefeuilles en parallèle mais par petits lots
      const batchSize = 5;
      for (let i = 0; i < users.length; i += batchSize) {
        const batch = users.slice(i, i + batchSize);
        const batchPromises = batch.map(async (user) => {
          try {
            const [commissionWallet, mainWallet] = await Promise.all([
              getCommissionWallet(user.id),
              getMainWallet(user.id)
            ]);
            
            if (commissionWallet) {
              wallets[user.id] = commissionWallet;
            }
            if (mainWallet) {
              mainWalletsData[user.id] = mainWallet;
            }
          } catch (err) {
            console.error(`Error loading wallets for user ${user.id}:`, err);
          }
        });
        
        await Promise.all(batchPromises);
      }
      
      setCommissionWallets(wallets);
      setMainWallets(mainWalletsData);
    } catch (err) {
      console.error('Error loading wallets:', err);
    }
  };

  const getCommissionWallet = async (userId: string): Promise<AgentCommissionWallet | null> => {
    try {
      const walletRef = doc(db, 'agent_commission_wallets', userId);
      const walletSnap = await getDoc(walletRef);
      
      if (!walletSnap.exists()) {
        return null;
      }
      
      return {
        id: walletSnap.id,
        userId,
        balance: walletSnap.data().balance || 0,
        currency: walletSnap.data().currency || 'XAF'
      };
    } catch (error) {
      console.error('Error getting commission wallet:', error);
      return null;
    }
  };

  const getMainWallet = async (userId: string): Promise<AgentMainWallet | null> => {
    try {
      const walletRef = doc(db, 'agent_wallets', userId);
      const walletSnap = await getDoc(walletRef);
      
      if (!walletSnap.exists()) {
        return null;
      }
      
      return {
        id: walletSnap.id,
        userId,
        balance: walletSnap.data().balance || 0,
        currency: walletSnap.data().currency || 'XAF'
      };
    } catch (error) {
      console.error('Error getting main wallet:', error);
      return null;
    }
  };

  const toggleCommissionConversion = async (userId: string, canConvert: boolean) => {
    try {
      setUpdatingUser(userId);
      setError(null);

      const userRef = doc(db, 'users', userId);
      await updateDoc(userRef, {
        canConvertCommission: canConvert
      });

      // Mettre à jour l'état local
      setAgentUsers(prev => prev.map(user => 
        user.id === userId 
          ? { ...user, canConvertCommission: canConvert }
          : user
      ));
    } catch (err) {
      console.error('Error updating commission conversion:', err);
      setError('Erreur lors de la mise à jour de la conversion de commission');
    } finally {
      setUpdatingUser(null);
    }
  };

  const handleSearch = () => {
    if (searchTerm.trim().length >= 2) {
      loadAgentUsers();
    } else {
      setError('Veuillez entrer au moins 2 caractères pour la recherche');
    }
  };

  const handleReset = () => {
    setSearchTerm('');
    setDebouncedSearchTerm('');
    setAgentUsers([]);
    setCommissionWallets({});
    setMainWallets({});
    setHasSearched(false);
    setError(null);
  };

  if (loading) {
    return (
      <BaseDashboard title="Gestion des Conversions de Commission Agent">
        <LoadingState message="Chargement des agents..." />
      </BaseDashboard>
    );
  }

  return (
    <BaseDashboard title="Gestion des Conversions de Commission Agent">
      <div className="space-y-6">
        {/* Zone de recherche optimisée */}
        <div className="bg-white rounded-lg shadow-sm p-6">
          <h2 className="text-lg font-semibold mb-4">Recherche d'agents</h2>
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
              <input
                type="text"
                placeholder="Rechercher par nom, prénom, email ou téléphone (min. 2 caractères)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleSearch}
                disabled={loading || searchTerm.trim().length < 2}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {loading ? (
                  <>
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                    <span>Recherche...</span>
                  </>
                ) : (
                  <>
                    <Search className="w-5 h-5" />
                    <span>Rechercher</span>
                  </>
                )}
              </button>
              <button
                onClick={handleReset}
                className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors flex items-center gap-2"
              >
                <RefreshCw className="w-5 h-5" />
                <span>Réinitialiser</span>
              </button>
            </div>
          </div>
          
          {!hasSearched && (
            <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4">
              <p className="text-blue-800">
                Utilisez la barre de recherche ci-dessus pour trouver des agents spécifiques. 
                Entrez au moins 2 caractères pour commencer la recherche.
              </p>
            </div>
          )}
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
            <p className="text-red-600">{error}</p>
          </div>
        )}

        {/* Message si aucune recherche effectuée */}
        {!hasSearched && agentUsers.length === 0 && !loading && (
          <div className="bg-gray-50 rounded-lg p-8 text-center">
            <Search className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-500 mb-2">Recherchez des agents pour gérer leurs conversions de commission</p>
            <p className="text-sm text-gray-400">
              Entrez un nom, prénom, email ou numéro de téléphone dans la barre de recherche
            </p>
          </div>
        )}

        {/* Message si recherche sans résultats */}
        {hasSearched && agentUsers.length === 0 && !loading && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-center">
            <p className="text-yellow-700">
              Aucun agent trouvé pour "{debouncedSearchTerm}". 
              Essayez avec d'autres termes de recherche.
            </p>
          </div>
        )}

        {/* Liste des agents */}
        {agentUsers.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm overflow-hidden">
            <div className="p-4 border-b border-gray-200 flex justify-between items-center">
              <h2 className="text-lg font-semibold">
                Agents trouvés ({agentUsers.length})
              </h2>
              <div className="text-sm text-gray-600">
                Recherche: "{debouncedSearchTerm}"
              </div>
            </div>
            
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">Agent</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">Solde Principal</th>
                    <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">Solde Commission</th>
                    <th className="px-6 py-3 text-right text-sm font-medium text-gray-500">Conversion</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {agentUsers.map((agent) => (
                    <tr key={agent.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 flex items-center justify-center bg-blue-100 rounded-full">
                            <span className="text-lg font-medium text-blue-600">
                              {agent.email[0]?.toUpperCase() || 'A'}
                            </span>
                          </div>
                          <div>
                            <div className="font-medium text-gray-900">
                              {agent.firstName && agent.lastName 
                                ? `${agent.firstName} ${agent.lastName}`
                                : agent.email}
                            </div>
                            <div className="text-sm text-gray-500">{agent.email}</div>
                            <div className="text-sm text-gray-500">ID: {agent.id.slice(0, 8)}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <Wallet className="w-5 h-5 text-blue-500" />
                          <span className="font-medium">
                            {mainWallets[agent.id] 
                              ? formatCurrency(mainWallets[agent.id].balance, mainWallets[agent.id].currency)
                              : (
                                <div className="flex items-center gap-1">
                                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                                  <span className="text-gray-500">Chargement...</span>
                                </div>
                              )}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <Trophy className="w-5 h-5 text-yellow-500" />
                          <span className="font-medium">
                            {commissionWallets[agent.id] 
                              ? formatCurrency(commissionWallets[agent.id].balance, commissionWallets[agent.id].currency)
                              : (
                                <div className="flex items-center gap-1">
                                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-yellow-600"></div>
                                  <span className="text-gray-500">Chargement...</span>
                                </div>
                              )}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          onClick={() => toggleCommissionConversion(agent.id, !agent.canConvertCommission)}
                          disabled={updatingUser === agent.id}
                          className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg transition-colors ${
                            agent.canConvertCommission
                              ? 'bg-green-100 text-green-800 hover:bg-green-200'
                              : 'bg-red-100 text-red-800 hover:bg-red-200'
                          } ${updatingUser === agent.id ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          {agent.canConvertCommission ? (
                            <>
                              <ToggleRight className="w-5 h-5" />
                              <span>Activée</span>
                            </>
                          ) : (
                            <>
                              <ToggleLeft className="w-5 h-5" />
                              <span>Désactivée</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </BaseDashboard>
  );
}