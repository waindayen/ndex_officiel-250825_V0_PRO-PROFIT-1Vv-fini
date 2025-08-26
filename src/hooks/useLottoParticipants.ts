import { useState, useEffect } from 'react';
import { collection, getDocs, query, where, limit, doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { LottoService } from '../services/lotto';
import { useAuth } from '../contexts/AuthContext';
import type { LottoParticipation } from '../services/lotto/types';

export function useLottoParticipants() {
  const { currentUser } = useAuth();
  const [participants, setParticipants] = useState<LottoParticipation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [scannedTicket, setScannedTicket] = useState<LottoParticipation | null>(null);

  // Charger les tickets de l'utilisateur
  const fetchUserTickets = async () => {
    if (!currentUser) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      
      console.log('Chargement des tickets pour:', currentUser.uid);
      
      // Requête optimisée pour récupérer les tickets actifs
      const participationsRef = collection(db, 'lotto_participations');
      const q = query(
        participationsRef,
        where('userId', '==', currentUser.uid),
        limit(20)
      );
      
      const snapshot = await getDocs(q);
      console.log('Tickets trouvés:', snapshot.size);
      
      const ticketsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as LottoParticipation[];

      // Filtrer côté client pour éviter l'index composite
      const activeTickets = ticketsData.filter(ticket => 
        ticket.status === 'active' || ticket.status === 'completed'
      );

      // Trier par date de purchase (plus récent en premier) côté client
      const sortedTickets = activeTickets.sort((a, b) => 
        new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime()
      );
      
      console.log('Tickets après tri:', sortedTickets.length);
      setParticipants(sortedTickets);
      setHasMore(false); // Pas de pagination pour simplifier
      
    } catch (err) {
      console.error('Error fetching user tickets:', err);
      setError('Erreur lors du chargement des tickets');
    } finally {
      setLoading(false);
    }
  };

  // Rechercher un ticket par ID
  const fetchTicketById = async (ticketId: string): Promise<LottoParticipation | null> => {
    try {
      setError(null);
      console.log('Recherche du ticket:', ticketId);
      
      const ticketRef = doc(db, 'lotto_participations', ticketId);
      const ticketSnap = await getDoc(ticketRef);
      
      if (ticketSnap.exists()) {
        const ticketData = {
          id: ticketSnap.id,
          ...ticketSnap.data()
        } as LottoParticipation;
        
        console.log('Ticket trouvé:', ticketData);
        setScannedTicket(ticketData);
        return ticketData;
      } else {
        console.log('Ticket non trouvé');
        setError('Ticket non trouvé');
        return null;
      }
    } catch (err) {
      console.error('Error fetching ticket by ID:', err);
      setError('Erreur lors de la récupération du ticket');
      return null;
    }
  };

  // Annuler une participation
  const cancelParticipation = async (participationId: string, cancelledBy: string) => {
    try {
      setError(null);
      await LottoService.cancelParticipation(participationId, cancelledBy);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Erreur lors de l\'annulation du ticket';
      setError(errorMessage);
      throw new Error(errorMessage);
    }
  };

  // Charger les tickets au montage du composant
  useEffect(() => {
    console.log('Hook useLottoParticipants - currentUser:', currentUser?.uid);
    fetchUserTickets();
  }, [currentUser]);

  return { 
    participants, 
    scannedTicket,
    setScannedTicket,
    fetchTicketById,
    loading, 
    error,
    hasMore,
    loadingMore,
    loadMoreParticipants: fetchUserTickets, // Recharger les tickets
    cancelParticipation,
    refreshParticipants: fetchUserTickets
  };
}