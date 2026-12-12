import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, X, Clock, User, Droplet, Calendar, Zap, MapPin } from 'lucide-react';
import Button from '../components/ui/Button';
import { apiFetch } from '../config/api';

const StationOrdersPage = () => {
    const { stationId } = useParams();
    const navigate = useNavigate();
    const [orders, setOrders] = useState([]);
    const [deliveryMen, setDeliveryMen] = useState([]);
    const [loading, setLoading] = useState(true);

    const fetchDeliveryMen = useCallback(async () => {
        try {
            const response = await apiFetch('/api/seller/delivery-men');
            if (response.ok) {
                const data = await response.json();
                setDeliveryMen(data);
            }
        } catch (error) {
            console.error('Error fetching delivery men:', error);
        }
    }, []);

    const fetchOrders = useCallback(async () => {
        try {
            const response = await apiFetch(`/api/orders/station/${stationId}`);
            if (response.ok) {
                const data = await response.json();
                setOrders(data);
            } else {
                console.error('Failed to fetch orders');
            }
        } catch (error) {
            console.error('Error fetching orders:', error);
        } finally {
            setLoading(false);
        }
    }, [stationId]);

    useEffect(() => {
        fetchOrders();
        fetchDeliveryMen();
    }, [fetchOrders, fetchDeliveryMen]);

    const handleAssignDelivery = async (orderId, deliveryManId, reassign = false) => {
        try {
            const response = await apiFetch(`/api/orders/${orderId}/assign`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ deliveryManId, reassign })
            });

            if (response.ok) {
                const updatedOrder = await response.json();
                setOrders((prev) => prev.map((o) => (o._id === updatedOrder._id ? updatedOrder : o)));
                alert(reassign ? 'Delivery partner reassigned successfully!' : 'Delivery man assigned successfully!');
            } else {
                const err = await response.json();
                alert(err.message || 'Failed to assign delivery man');
            }
        } catch (error) {
            console.error('Error assigning delivery man:', error);
        }
    };

    const handleStatusUpdate = async (orderId, newStatus) => {
        try {
            const response = await apiFetch(`/api/orders/${orderId}/status`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ status: newStatus })
            });

            if (response.ok) {
                const updatedOrder = await response.json();
                setOrders((prev) => prev.map((o) => (o._id === updatedOrder._id ? updatedOrder : o)));
            } else {
                const err = await response.json();
                alert(err.message || 'Failed to update order status');
            }
        } catch (error) {
            console.error('Error updating status:', error);
        }
    };

    const getStatusColor = (status) => {
        switch (status) {
            case 'pending': return 'bg-yellow-100 text-yellow-700';
            case 'accepted': return 'bg-blue-100 text-blue-700';
            case 'completed': return 'bg-green-100 text-green-700';
            case 'rejected': return 'bg-red-100 text-red-700';
            case 'cancelled': return 'bg-neutral-100 text-neutral-600';
            default: return 'bg-neutral-100 text-neutral-600';
        }
    };

    if (loading) return <div className="p-8 text-center text-neutral-500">Loading orders...</div>;

    const pendingOrders = orders.filter((o) => o.status === 'pending');
    const pastOrders = orders.filter((o) => o.status !== 'pending');

    return (
        <div className="min-h-screen bg-neutral-50 p-4 sm:p-8">
            <div className="max-w-4xl mx-auto">
                <div className="flex items-center gap-4 mb-8">
                    <button onClick={() => navigate('/seller-dashboard')} className="p-2 hover:bg-white rounded-full transition-colors">
                        <ArrowLeft size={24} className="text-neutral-600" />
                    </button>
                    <h1 className="text-2xl font-bold text-neutral-900">Manage Orders</h1>
                </div>

                {/* Pending Orders Section */}
                <div className="mb-8">
                    <h2 className="text-lg font-bold text-neutral-900 mb-4 flex items-center gap-2">
                        <Clock size={20} className="text-yellow-500" /> Pending Requests ({pendingOrders.length})
                    </h2>

                    {pendingOrders.length === 0 ? (
                        <div className="bg-white rounded-xl p-8 text-center border border-neutral-200 text-neutral-500 italic">
                            No pending orders at the moment.
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {pendingOrders.map((order) => (
                                <div key={order._id} className="bg-white rounded-xl shadow-sm border border-neutral-200 p-6 flex flex-col sm:flex-row justify-between gap-6 border-l-4 border-l-yellow-400">
                                    <div className="space-y-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold bg-neutral-100 text-neutral-600 px-2 py-1 rounded">
                                                ID: {order._id.slice(-6)}
                                            </span>
                                            <span className="text-xs text-neutral-400">
                                                {new Date(order.createdAt).toLocaleString()}
                                            </span>
                                            <span className="text-xs font-medium bg-neutral-100 text-neutral-700 px-2 py-0.5 rounded capitalize">
                                                {order.paymentMethod || 'cash'}
                                            </span>
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-neutral-900 text-lg flex items-center gap-2">
                                                {order.customerId?.name || 'Unknown User'}
                                                <span className="text-sm font-normal text-neutral-500">({order.customerId?.phone || 'No phone'})</span>
                                            </h3>
                                            <div className="flex items-center gap-4 mt-1 text-sm text-neutral-600">
                                                <div className="flex items-center gap-1 capitalize">
                                                    {order.fuelType === 'ev' ? <Zap size={14} /> : <Droplet size={14} />} {order.fuelType === 'ev' ? 'EV Charging' : order.fuelType}
                                                </div>
                                                <div className="font-semibold text-neutral-900">
                                                    {order.quantity} {order.fuelType === 'ev' ? 'kw' : 'Liters'}
                                                </div>
                                            </div>
                                            {order.deliveryAddress && (
                                                <div className="flex items-center gap-1.5 text-xs text-neutral-500 mt-2">
                                                    <MapPin size={12} /> {order.deliveryAddress}
                                                </div>
                                            )}
                                        </div>
                                        <div className="text-xl font-bold text-neutral-900">
                                            ₹{order.totalPrice.toLocaleString()}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-3 self-start sm:self-center w-full sm:w-auto">
                                        <Button
                                            onClick={() => handleStatusUpdate(order._id, 'rejected')}
                                            className="flex-1 sm:flex-none border-red-200 text-red-600 hover:bg-red-50 bg-white"
                                        >
                                            <X size={18} className="mr-2" /> Reject
                                        </Button>
                                        <Button
                                            onClick={() => handleStatusUpdate(order._id, 'accepted')}
                                            variant="primary"
                                            className="flex-1 sm:flex-none bg-green-600 hover:bg-green-700 border-transparent"
                                        >
                                            <Check size={18} className="mr-2" /> Accept
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Past Orders Section */}
                <div>
                    <h2 className="text-lg font-bold text-neutral-900 mb-4 flex items-center gap-2">
                        <Calendar size={20} className="text-neutral-500" /> Order History
                    </h2>

                    <div className="bg-white rounded-xl shadow-sm border border-neutral-200 overflow-hidden">
                        {pastOrders.length === 0 ? (
                            <div className="p-8 text-center text-neutral-500 italic">
                                No past order history.
                            </div>
                        ) : (
                            <div className="divide-y divide-neutral-100">
                                {pastOrders.map((order) => {
                                    const assignedId = order.deliveryManId?._id || order.deliveryManId || '';
                                    const assignedName = order.deliveryManId?.name || deliveryMen.find((dm) => dm._id === assignedId)?.name || 'Delivery Specialist';
                                    const canAssignInitial = order.status === 'accepted' && !assignedId;
                                    const canReassignBeforePickup = order.status === 'accepted' && order.deliveryStatus === 'assigned' && Boolean(assignedId);

                                    return (
                                        <div key={order._id} className="p-4 sm:p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 hover:bg-neutral-50 transition-colors">
                                            <div>
                                                <div className="flex items-center gap-3 mb-1">
                                                    <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${getStatusColor(order.status)}`}>
                                                        {order.status}
                                                    </span>
                                                    <span className="text-xs text-neutral-400">
                                                        {new Date(order.createdAt).toLocaleDateString()}
                                                    </span>
                                                    <span className="text-xs text-neutral-500 capitalize">
                                                        {order.paymentMethod || 'cash'} • {order.paymentStatus}
                                                    </span>
                                                </div>
                                                <div className="font-medium text-neutral-900">
                                                    {order.quantity}{order.fuelType === 'ev' ? 'kw' : 'L'} {order.fuelType === 'ev' ? 'EV Charging' : order.fuelType} • ₹{order.totalPrice}
                                                </div>
                                                <div className="text-sm text-neutral-500">
                                                    Customer: {order.customerId?.name || 'Unknown'}
                                                </div>
                                                {order.deliveryAddress && (
                                                    <div className="text-xs text-neutral-500 mt-0.5 flex items-center gap-1">
                                                        <MapPin size={12} /> {order.deliveryAddress}
                                                    </div>
                                                )}
                                                {assignedId && (
                                                    <div className="text-xs font-bold text-orange-600 mt-1 flex items-center gap-1">
                                                        <User size={12} /> Assigned to: {assignedName}
                                                        <span className="text-neutral-400 capitalize">({order.deliveryStatus.replace(/_/g, ' ')})</span>
                                                    </div>
                                                )}
                                            </div>

                                            <div className="flex flex-col gap-2 items-end">
                                                {canAssignInitial && (
                                                    <select
                                                        className="text-xs p-2 rounded border border-neutral-200 outline-none focus:border-green-500"
                                                        onChange={(e) => {
                                                            if (e.target.value) handleAssignDelivery(order._id, e.target.value, false);
                                                        }}
                                                        defaultValue=""
                                                    >
                                                        <option value="" disabled>Assign Delivery Man</option>
                                                        {deliveryMen.map((dm) => (
                                                            <option key={dm._id} value={dm._id}>{dm.name}</option>
                                                        ))}
                                                    </select>
                                                )}

                                                {canReassignBeforePickup && (
                                                    <select
                                                        className="text-xs p-2 rounded border border-neutral-200 outline-none focus:border-orange-500"
                                                        value=""
                                                        onChange={(e) => {
                                                            if (e.target.value) handleAssignDelivery(order._id, e.target.value, true);
                                                        }}
                                                    >
                                                        <option value="" disabled>Reassign Partner</option>
                                                        {deliveryMen
                                                            .filter((dm) => dm._id !== assignedId)
                                                            .map((dm) => (
                                                                <option key={dm._id} value={dm._id}>{dm.name}</option>
                                                            ))}
                                                    </select>
                                                )}

                                                {order.status === 'accepted' && assignedId && order.deliveryStatus !== 'delivered' && (
                                                    <span className="text-xs text-neutral-500 italic">
                                                        Awaiting delivery confirmation
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default StationOrdersPage;
